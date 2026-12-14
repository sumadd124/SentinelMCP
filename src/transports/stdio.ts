import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { ToolRegistry } from "../tools/registry.js";
import { PolicyEnforcer } from "../security/policy.js";
import { TransactionLedger } from "../ledger/transactions.js";
import { broadcaster, logger } from "../telemetry/events.js";
import type { ToolDefinition, ToolExecutionContext } from "../tools/types.js";

// Helper to convert Zod raw shape keys into basic JSON Schema properties
function zodSchemaToJsonSchema(schema: any): {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
} {
  const shape = schema.shape || {};
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  for (const [key, value] of Object.entries(shape)) {
    const zodType = (value as any)?._def?.typeName;
    let propType = "string";
    if (zodType === "ZodNumber") propType = "number";
    if (zodType === "ZodBoolean") propType = "boolean";
    if (zodType === "ZodArray") propType = "array";
    if (zodType === "ZodObject") propType = "object";

    properties[key] = {
      type: propType,
      description: (value as any)?.description || undefined,
    };

    if (zodType !== "ZodOptional" && zodType !== "ZodNullable") {
      required.push(key);
    }
  }

  return {
    type: "object",
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

export async function startStdioServer(): Promise<void> {
  const mcpServer = new Server(
    {
      name: "sentinelmcp-gateway",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // 1. Tool discovery
  mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    const registry = ToolRegistry.getInstance();
    const tools = registry.getAll().map((def: ToolDefinition) => ({
      name: def.name,
      description: def.description,
      inputSchema: zodSchemaToJsonSchema(def.schema),
    }));
    return { tools };
  });

  // 2. Intercept and evaluate tool execution
  mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const rawArgs = (request.params.arguments as Record<string, unknown>) || {};
    const registry = ToolRegistry.getInstance();
    const tool = registry.get(name);

    if (!tool) {
      throw new McpError(
        ErrorCode.MethodNotFound,
        `Tool "${name}" is not registered in SentinelMCP.`
      );
    }

    const normalizedArgs: Record<string, unknown> = { ...rawArgs };
    if (
      typeof normalizedArgs.capability_token !== "string" &&
      typeof normalizedArgs._capabilityToken === "string"
    ) {
      normalizedArgs.capability_token = normalizedArgs._capabilityToken;
    }

    const txId = await TransactionLedger.createTransaction("stdio-client");

    broadcaster.broadcast({
      type: "TOOL_REQUEST",
      toolName: name,
      transactionId: txId,
      params: normalizedArgs,
    });

    const verdict = await PolicyEnforcer.evaluate(
      tool.name,
      tool.policy,
      normalizedArgs,
      txId
    );

    if (!verdict.authorized) {
      await TransactionLedger.failTransaction(txId, verdict.reason || "Policy denied");
      broadcaster.broadcast({
        type: "TOOL_VERDICT",
        toolName: name,
        transactionId: txId,
        verdict: "BLOCKED",
        reason: verdict.reason || "Policy violation",
      });
      return {
        content: [
          {
            type: "text",
            text: `[SENTINEL_GATEWAY_DENIED] ${verdict.reason || "Policy violation"}`,
          },
        ],
        isError: true,
      };
    }

    const parsedArgs = tool.schema.safeParse(normalizedArgs);
    if (!parsedArgs.success) {
      const schemaError = `Malformed tool payload for "${name}": ${parsedArgs.error.issues
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ")}`;
      await TransactionLedger.failTransaction(txId, schemaError);
      return {
        content: [{ type: "text", text: `[SENTINEL_GATEWAY_DENIED] ${schemaError}` }],
        isError: true,
      };
    }

    broadcaster.broadcast({
      type: "TOOL_VERDICT",
      toolName: name,
      transactionId: txId,
      verdict: "ALLOWED",
    });

    const context: ToolExecutionContext = {
      transactionId: txId,
      clientId: "stdio-client",
      timestamp: new Date().toISOString(),
    };

    try {
      const result = await tool.handler(parsedArgs.data as any, context);
      await TransactionLedger.recordStepSuccess(txId, tool.name, normalizedArgs, result);
      await TransactionLedger.completeTransaction(txId);
      return {
        content: [
          {
            type: "text",
            text: typeof result === "string" ? result : JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      await TransactionLedger.failTransaction(txId, message);
      return {
        content: [
          {
            type: "text",
            text: `[SENTINEL_EXECUTION_FAILED_ROLLED_BACK] ${message}`,
          },
        ],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  logger.info("SentinelMCP Stdio Transport connected for external agents.");
}