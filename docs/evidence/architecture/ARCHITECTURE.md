# SentinelMCP — System Architecture & Request Flow

> **Verified Against Repository Commit:** `1f1fad7` (`main`)
> **Audit Date:** 2026-12-14

---

## 1. High-Level Architecture

SentinelMCP is a zero-trust security gateway and transaction monitor positioned between AI agent runtimes (e.g., Claude Desktop, custom MCP clients, or HTTP/dashboard clients) and tool handlers.

```mermaid
flowchart TB
    subgraph Clients["Agent & Operator Clients"]
        MCPClient["MCP Client (In-Memory / Stdio)"]
        Dashboard["Next.js Dashboard (packages/dashboard)"]
        HTTPClient["HTTP / API Client"]
    end

    subgraph Gateway["SentinelMCP Gateway (Node.js / TypeScript)"]
        HTTP["Fastify HTTP & SSE Server (src/index.ts)"]
        MCPAdapter["Official MCP Adapter (src/mcp.ts)"]
        StdioAdapter["Stdio MCP Transport (src/transports/stdio.ts)"]
        Registry["Singleton Tool Registry (src/tools/registry.ts)"]
        Policy["Policy Enforcer (src/security/policy.ts)"]
        Guardrail["Dual-Tier Guardrail Engine (src/security/guardrail.ts)"]
        CapToken["HMAC-SHA256 Capability Manager (src/security/capability.ts)"]
        Ledger["Transaction Ledger (src/ledger/transactions.ts)"]
        Saga["Saga Rollback Engine (src/ledger/rollback.ts)"]
        Telemetry["Telemetry Broadcaster (src/telemetry/events.ts)"]
    end

    subgraph Persistence["Database & Cloud Services"]
        DB["@libsql/client (Local SQLite WAL or Remote Turso)"]
        Bedrock["AWS Bedrock Guardrails (Optional, BEDROCK_ENABLED=true)"]
    end

    HTTPClient --> HTTP
    Dashboard -->|REST + SSE /sse| HTTP
    MCPClient -->|MCP Protocol| MCPAdapter
    MCPClient -->|Stdio JSON-RPC| StdioAdapter

    HTTP --> Registry
    HTTP --> Policy
    HTTP --> Ledger
    HTTP --> Telemetry

    MCPAdapter --> Registry
    MCPAdapter --> Policy
    MCPAdapter --> Ledger
    MCPAdapter --> Telemetry

    StdioAdapter --> Registry
    StdioAdapter --> Guardrail
    StdioAdapter --> CapToken
    StdioAdapter --> Telemetry

    Policy --> Guardrail
    Policy --> CapToken
    Policy --> DB
    Guardrail -->|BEDROCK_ENABLED=true| Bedrock
    CapToken --> DB
    Ledger --> DB
    Ledger --> Saga
    Saga --> DB
    Saga --> Telemetry
```

---

## 2. Tool Execution Request Flow (Zero-Trust Pipeline)

Every tool call routed through `src/mcp.ts` or `src/index.ts` (`executeGatewayToolCall`) traverses the following deterministic pipeline:

```mermaid
sequenceDiagram
    participant Client as Agent / Client
    participant GW as Gateway (mcp.ts / index.ts)
    participant TX as TransactionLedger
    participant PE as PolicyEnforcer
    participant GR as GuardrailProvider
    participant CT as CapabilityTokenManager
    participant DB as SQLite / Turso (@libsql/client)
    participant Tool as Tool Handler
    participant Saga as SagaRollbackEngine

    Client->>GW: Invoke tool(name, args)
    GW->>TX: createTransaction(clientId)
    TX->>DB: INSERT INTO transactions (status='STARTED')
    GW-->>Client: Broadcast TOOL_REQUEST via /sse

    GW->>PE: evaluate(toolName, policy, args, txId)
    opt policy.inspectContentFields configured
        PE->>GR: inspectText(aggregatedContent)
        alt Prohibited pattern or Bedrock intervention
            GR-->>PE: { allowed: false }
            PE->>DB: INSERT INTO audit_events (verdict='BLOCKED')
            PE-->>GW: { authorized: false }
            GW->>TX: failTransaction(txId, reason)
            TX->>Saga: rollbackTransaction(txId)
            GW-->>Client: BLOCKED error response
        end
    end

    opt policy.requiresCapabilityToken == true
        PE->>CT: verifyAndConsume(token, toolName, amount, txId)
        CT->>CT: Timing-safe HMAC-SHA256 signature check
        CT->>CT: Decode base64url claims JSON
        CT->>CT: Check expiresAt > now
        CT->>CT: Check claims.action === expectedAction
        CT->>CT: Check amount <= claims.maxAmount
        CT->>DB: SELECT nonce FROM nonces WHERE nonce = ?
        alt Replay detected or check failed
            CT-->>PE: { valid: false, error }
            PE->>DB: INSERT INTO audit_events (verdict='BLOCKED')
            PE-->>GW: { authorized: false }
            GW->>TX: failTransaction(txId, reason)
            TX->>Saga: rollbackTransaction(txId)
            GW-->>Client: BLOCKED error response
        else Valid & unused nonce
            CT->>DB: INSERT INTO nonces (nonce, expires_at, used_at)
            CT-->>PE: { valid: true, claims }
        end
    end

    PE->>DB: INSERT INTO audit_events (verdict='ALLOWED')
    PE-->>GW: { authorized: true }

    GW->>Tool: handler(args, context)
    alt Handler succeeds
        Tool-->>GW: result
        GW->>TX: recordStepSuccess(txId, toolName, args, result)
        TX->>DB: INSERT INTO transaction_steps (status='SUCCESS')
        opt autoCompleteTransaction
            GW->>TX: completeTransaction(txId)
            TX->>DB: UPDATE transactions SET status='COMPLETED'
        end
        GW-->>Client: Tool result (ALLOWED)
    else Handler throws error
        Tool--xGW: Error
        GW->>TX: failTransaction(txId, errMessage)
        TX->>Saga: rollbackTransaction(txId)
        loop Each SUCCESS step in step_order DESC
            Saga->>Tool: compensate(input, output)
            Saga->>DB: UPDATE transaction_steps SET status='COMPENSATED'
        end
        Saga->>DB: UPDATE transactions SET status='ROLLED_BACK'
        GW-->>Client: Rolled-back error response
    end
```

---

## 3. Core Subsystems & Source Modules

| Subsystem | Source File(s) | Responsibility |
| :--- | :--- | :--- |
| **Configuration** | `src/config.ts` | Loads `.env` via `dotenv`, validates env vars with Zod (`PORT`, `HOST`, `CAPABILITY_SECRET` min 32 chars, `BEDROCK_ENABLED`, `DATABASE_PATH`, etc.). |
| **HTTP & SSE Gateway** | `src/index.ts`, `src/cli.ts` | Fastify server exposing `/`, `/health`, `/sse`, `/api/audit/events`, `/api/transactions`, `/api/tokens/issue`, `/api/tools/execute`, `/api/attack-lab/run`. |
| **Legacy HTTP Server** | `src/server.ts` | Earlier Fastify server definition; currently unused by `src/cli.ts` and `src/index.ts`. |
| **MCP Protocol Adapter** | `src/mcp.ts` | `@modelcontextprotocol/sdk` `McpServer` wrapping registered tools with `PolicyEnforcer`, `TransactionLedger`, and SSE telemetry. |
| **Stdio Transport** | `src/transports/stdio.ts`, `src/transports/stdio-runner.ts` | Stdio MCP server for local agent runtimes (e.g., Claude Desktop). See Known Limitations for parity gaps with `src/mcp.ts`. |
| **Capability Token Engine** | `src/security/capability.ts` | HMAC-SHA256 signing, `timingSafeEqual` verification, TTL enforcement, action binding, `maxAmount` check, and SQLite/Turso nonce replay prevention. |
| **Guardrail Engine** | `src/security/guardrail.ts` | Dual-tier content inspection: `LocalDemoGuardrailProvider` (6 regex patterns) or `BedrockGuardrailProvider` (AWS Bedrock `ApplyGuardrailCommand`, fail-closed). |
| **Policy Enforcer** | `src/security/policy.ts` | Orchestrates content guardrail inspection, capability token verification, and `audit_events` persistence. |
| **Database & Migrations** | `src/ledger/database.ts` | `@libsql/client` connector supporting local SQLite (`data/sentinel_ledger.db`, WAL mode) and remote Turso (`TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`). |
| **Transaction Ledger** | `src/ledger/transactions.ts` | Tracks transactions (`STARTED`, `COMPLETED`, `ROLLED_BACK`, `BLOCKED`) and ordered steps (`SUCCESS`, `COMPENSATED`, `COMPENSATION_FAILED`). |
| **Saga Rollback Engine** | `src/ledger/rollback.ts` | Executes registered compensation handlers in reverse `step_order DESC` when a transaction fails or a downstream step is blocked. |
| **Tool Registry & Sandbox** | `src/tools/registry.ts`, `src/tools/handlers.ts`, `src/tools/types.ts` | Singleton registry and 6 built-in sandbox tools (`read_invoice`, `check_balance`, `execute_transfer`, `create_user_record`, `delete_record`, `send_email`). |
| **Dashboard UI** | `packages/dashboard/` | Next.js 16.4.2 App Router dashboard with 9 pages consuming `/sse`, `/api/audit/events`, `/api/transactions`, `/api/tokens/issue`, and `/api/attack-lab/run`. |

---

## 4. Database Schema (`src/ledger/database.ts`)

- `mock_accounts (account_id TEXT PRIMARY KEY, balance REAL NOT NULL)` — Seeded with `ACC_1001` ($1000.0) and `ACC_2002` ($200.0).
- `nonces (nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, used_at INTEGER NOT NULL)` — Single-use capability token replay prevention store.
- `transactions (id TEXT PRIMARY KEY, initiator TEXT, client_id TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)` — Saga transaction headers.
- `transaction_steps (id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL, step_order INTEGER DEFAULT 1, tool_name TEXT NOT NULL, input_payload TEXT NOT NULL, output_payload TEXT, status TEXT NOT NULL, compensation_payload TEXT, created_at TEXT NOT NULL)` — Ordered step execution records for compensation and forensics.
- `records (id TEXT PRIMARY KEY, content TEXT NOT NULL, created_at TEXT NOT NULL)` — Sandbox records table manipulated by `create_user_record` and `delete_record`.
- `audit_events (id INTEGER PRIMARY KEY AUTOINCREMENT, event_type TEXT NOT NULL, tool_name TEXT, verdict TEXT NOT NULL, reason TEXT, timestamp TEXT NOT NULL)` — Persistent policy decision log.

---

## 5. Known Limitations (Verified at M1 Baseline)

The following gaps were verified directly in the repository during the M1 audit and are scheduled for remediation in **M2**:

1. **Unredacted Token Persistence & Broadcast:** `TransactionLedger.recordStepSuccess()` stores raw `JSON.stringify(input)` (including `capability_token`), `src/index.ts` broadcasts raw `args` over `/sse`, and `packages/dashboard/src/app/forensics/page.tsx` renders `step.input_payload` without redaction.
2. **Malformed Token Payload Validation:** `verifyCapabilityToken()` splits on `.` without checking `parts.length === 2` or strictly validating decoded claims (`nonce`, `expiresAt`, `action`, `scope`, `maxAmount`) with a fail-closed schema.
3. **Unenforced Policy Fields:** `policy.maxTransferThreshold` (configured on `execute_transfer`) is not evaluated in `PolicyEnforcer.evaluate()`, and `claims.scope` is stored in tokens but not validated at verification time.
4. **Stdio Transport Parity Gap:** `src/transports/stdio.ts` checks `rawArgs._capabilityToken` instead of `capability_token` (used by `src/tools/handlers.ts` and `src/security/policy.ts`), bypasses `PolicyEnforcer` audit logging, and does not create Saga transactions.
5. **HTTP Tool Input Validation:** `POST /api/tools/execute` passes `args` directly to `tool.handler()` without validating against `tool.schema` (Zod).
6. **Permissive CORS in `src/index.ts`:** `cors({ origin: true, credentials: true })` reflects any origin.
7. **Unauthenticated Token Issuance Endpoint:** `POST /api/tokens/issue` is designed for local/demo operator use and has no authentication gate (must not be exposed publicly without an auth layer).
8. **Test Suite Contention:** Default `npm test` (`vitest run`) runs test files in parallel against the same database, causing timeouts on `tests/attack-lab.test.ts` (>5s) and `tests/capability.test.ts` (hook timeout). Running with `--no-file-parallelism --testTimeout=15000` passes 9/9.
9. **Dashboard Offline Build & Font Fetch:** `npm run build:dashboard` fails in offline/restricted environments because `packages/dashboard/src/app/layout.tsx` imports `Geist` and `Geist_Mono` via `next/font/google`, and Next.js `16.4.2` reports a security advisory.
10. **Static Demo Widgets in Dashboard:** `SecurityAnalytics.tsx`, `ForensicsTimeline.tsx`, and `RiskIntelligence.tsx` contain static demo metrics/timelines alongside live SQLite-backed sections.
