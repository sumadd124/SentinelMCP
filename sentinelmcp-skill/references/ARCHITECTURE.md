# SentinelMCP — Architecture Reference

## Overview

SentinelMCP operates as a zero-trust enforcement boundary between AI agent runtimes and backend Model Context Protocol (MCP) tools. Every tool invocation passes through a deterministic pipeline:

1. **Transaction Registration:** Assigns a `tx_<uuid>` identifier in the SQLite/Turso ledger (`transactions`).
2. **Policy & Guardrail Evaluation (`PolicyEnforcer`):**
   - Validates arguments are a plain JSON object.
   - Enforces `maxTransferThreshold` on financial transfer tools.
   - Scans configured text fields (`inspectContentFields`) using either `LocalDemoGuardrailProvider` or fail-closed `BedrockGuardrailProvider`.
   - Verifies signed HMAC-SHA256 capability tokens for privileged tools (`requiresCapabilityToken: true`) and atomically records the UUIDv4 nonce in `nonces`.
   - Persists the `ALLOWED` or `BLOCKED` verdict into `audit_events`.
3. **Schema Validation:** Validates tool arguments against the tool's Zod schema (`tool.schema.safeParse`) before invoking the handler.
4. **Execution & Step Logging:** Runs `tool.handler`, redacts sensitive fields (`capability_token`, secrets) via `redactSensitivePayload`, and records the step in `transaction_steps`.
5. **Saga Compensation Rollback:** If any downstream step is blocked or throws an error, `SagaRollbackEngine` queries prior `SUCCESS` steps in reverse `step_order DESC`, runs each tool's registered compensation handler, marks steps `COMPENSATED`, and marks the transaction `ROLLED_BACK`.

## Transports

- **HTTP & SSE Gateway (`node dist/cli.js http`):** Exposes REST endpoints (`/health`, `/api/audit/events`, `/api/transactions`, `/api/tokens/issue`, `/api/tools/execute`, `/api/attack-lab/run`) and real-time redacted telemetry on `/sse`.
- **MCP Stdio Transport (`node dist/cli.js stdio`):** JSON-RPC stdio server for local MCP clients (e.g., Claude Desktop), enforcing the same `PolicyEnforcer`, Zod validation, and `TransactionLedger` pipeline.

## Persistence Tables

- `mock_accounts`: Sandbox account balances (`ACC_1001`, `ACC_2002`).
- `nonces`: Single-use UUIDv4 nonces for replay prevention.
- `transactions` & `transaction_steps`: Multi-step Saga tracking and compensation history.
- `records`: Sandbox text records table (`create_user_record`, `delete_record`).
- `audit_events`: Chronological policy verdict log.
