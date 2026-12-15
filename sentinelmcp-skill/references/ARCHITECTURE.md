# SentinelMCP — Architecture Reference

This document describes:
1. The **Standalone Security Scanner** architecture **included in this Skill package**.
2. The **SentinelMCP Gateway** architecture belonging to the **separate open-source project** (reference context only; not bundled in this Skill).

---

## 1. Included in This Skill: Standalone Scanner Architecture

The Skill package is a self-contained, zero-dependency ESM Node.js CLI under `scripts/`:

- **`scripts/scanner.mjs`** — CLI argument parser, fail-closed validator, orchestrator, severity threshold evaluator (`--fail-on`), and text/JSON report formatter.
- **`scripts/lib/config-audit.mjs`** — Parses `.env` files and MCP `.json` configs (`env` and `mcpServers.*.env`), runs secret-leak regexes, and validates SentinelMCP configuration invariants without exposing raw secret values.
- **`scripts/lib/payload-inspector.mjs`** — Recursively extracts string fields from `{ toolName, args }` payloads (skipping token fields during content scans), evaluates deterministic guardrail patterns, checks privileged tool token format, and validates `execute_transfer` amount bounds.
- **`scripts/lib/gateway-probe.mjs`** — Optional read-only HTTP/HTTPS probe using built-in Node.js `fetch` and `AbortController` to inspect an independently running SentinelMCP Gateway's `/health`, `/api/audit/events`, and `/api/transactions` endpoints and detect unredacted historical tokens. It only queries an independently running Gateway and does **not** install, start, or enforce policies on it.

All four modules rely exclusively on built-in Node.js APIs (`node:fs`, `node:path`, `node:url`, global `fetch`). The standalone scanner reports findings and exit codes only; it does not block or enforce tool calls at runtime.

---

## 2. Reference Only: Separate SentinelMCP Gateway Architecture

> **Not Bundled in This Skill:** The architecture below describes the separate open-source SentinelMCP Gateway runtime that this scanner is designed to audit and optionally probe.

### Request Pipeline (Gateway Project)
In a deployed SentinelMCP Gateway, every tool invocation passes through a deterministic pipeline:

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

### Transports (Gateway Project)
- **HTTP & SSE Gateway:** Exposes REST endpoints (`/health`, `/api/audit/events`, `/api/transactions`, `/api/tokens/issue`, `/api/tools/execute`, `/api/attack-lab/run`) and real-time redacted telemetry on `/sse`.
- **MCP Stdio Transport:** JSON-RPC stdio server for local MCP clients (e.g., Claude Desktop), enforcing the same `PolicyEnforcer`, Zod validation, and `TransactionLedger` pipeline.

### Persistence Tables (Gateway Project)
- `mock_accounts`: Sandbox account balances (`ACC_1001`, `ACC_2002`).
- `nonces`: Single-use UUIDv4 nonces for replay prevention.
- `transactions` & `transaction_steps`: Multi-step Saga tracking and compensation history.
- `records`: Sandbox text records table (`create_user_record`, `delete_record`).
- `audit_events`: Chronological policy verdict log.
