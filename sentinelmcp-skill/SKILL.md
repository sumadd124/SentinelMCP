---
name: sentinelmcp-security-gateway
description: Zero-trust security gateway, capability-token policy enforcer, Saga transaction monitor, and pre-flight security scanner for AI agents using the Model Context Protocol (MCP). Use when auditing MCP gateway configurations, inspecting tool payloads for prompt injection or policy violations, issuing/verifying HMAC-SHA256 capability tokens, probing SentinelMCP health and audit ledgers, or verifying Saga rollback integrity.
version: 1.0.0
---

# SentinelMCP Security Gateway Skill

SentinelMCP is a zero-trust security gateway and transaction monitor positioned between AI agent runtimes (e.g., Claude Desktop, Agensi agents, custom MCP orchestrators) and backend Model Context Protocol (MCP) tool handlers.

This Skill equips an AI agent to:
1. Connect to and operate a **SentinelMCP Gateway** over **HTTP/SSE** or **MCP Stdio**.
2. Enforce and verify **HMAC-SHA256 single-use capability tokens**, **dual-tier prompt guardrails**, and **Saga reverse-compensation rollbacks**.
3. Run the bundled zero-dependency **Node.js Security Scanner** (`scripts/scanner.mjs`) to audit configuration files, pre-screen tool payloads, and probe live gateway posture.

---

## 1. Prerequisites & Installation

- **Node.js:** v20+ (v22+ recommended)
- **npm:** v10+ (required only when running the SentinelMCP Gateway server; the bundled scanner in `scripts/scanner.mjs` uses only built-in Node.js modules and requires zero npm installs).

### Running the SentinelMCP Gateway (from the SentinelMCP repository)
```bash
git clone https://github.com/sumadd124/SentinelMCP.git
cd SentinelMCP
npm install
cp .env.example .env
# Edit .env: set a strong CAPABILITY_SECRET (>= 32 chars) and set PORT=3001 (or match your PORT below)
npm run build:gateway
```

Start in **HTTP/SSE Gateway mode** (uses `PORT` from `.env`, or defaults to `3001` when `PORT` is unset; note that the repo's `.env.example` starts with `PORT=3000` unless changed to `3001`):
```bash
node dist/cli.js http
```

Start in **MCP Stdio mode** (for Claude Desktop or local MCP clients):
```bash
node dist/cli.js stdio
```

See [config/config.example](config/config.example) for the complete environment and MCP client configuration template (including `cwd` and `DATABASE_PATH`).

---

## 2. Connecting to SentinelMCP

### Option A: HTTP & SSE API
Default base URL: `http://127.0.0.1:3001` (or `PORT` from `.env`).

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/` | Service index, version, and active endpoint map |
| `GET` | `/health` | Gateway liveness check (`{ status: "ok", service, timestamp }`) |
| `GET` | `/sse` | Real-time Server-Sent Events telemetry stream (sensitive params redacted) |
| `GET` | `/api/audit/events` | Last 50 persisted policy decisions from `audit_events` |
| `GET` | `/api/transactions` | Last 30 Saga `transactions`, ordered `transaction_steps`, and `mock_accounts` |
| `POST` | `/api/tokens/issue` | Issue a signed HMAC-SHA256 capability token (local/operator use only) |
| `POST` | `/api/tools/execute` | Execute a registered tool through PolicyEnforcer, Zod validation, and Saga ledger |
| `POST` | `/api/attack-lab/run` | Run one of 4 built-in security verification scenarios (`TOKEN_REPLAY`, `UNAUTHORIZED_ACCESS`, `EXPIRED_TOKEN`, `SAGA_ROLLBACK`) |

### Option B: MCP Stdio Transport
Configure your MCP client (e.g., `claude_desktop_config.json`) to launch `node /path/to/SentinelMCP/dist/cli.js stdio` with `CAPABILITY_SECRET` and `DATABASE_PATH` (or Turso credentials) in `env`. See [config/config.example](config/config.example).

---

## 3. Supported Security Capabilities & Tools

SentinelMCP enforces the following verified controls on every tool invocation:
- **Capability-Based Authorization:** Privileged tools require an HMAC-SHA256 token (`<base64url_claims>.<base64url_sig>`) verified via `crypto.timingSafeEqual`, strict Zod claims validation, TTL check (`expiresAt > now`), exact `action` match, and `maxAmount` ceiling.
- **Single-Use Replay Prevention:** UUIDv4 nonces are persisted to SQLite/Turso (`nonces` table); replaying a consumed token is rejected immediately.
- **Dual-Tier Content Guardrails:**
  - *Local Deterministic Tier (`BEDROCK_ENABLED=false`):* Blocks SQL destruction (`drop table`), prompt override (`ignore previous instructions`, `system override`), XSS (`<script.*?>`), bulk destruction (`delete all records`), and `exploit` markers.
  - *Cloud Tier (`BEDROCK_ENABLED=true`):* Calls AWS Bedrock `ApplyGuardrailCommand` in fail-closed mode.
- **Policy Thresholds & Fail-Closed Validation:** Enforces `maxTransferThreshold` (`10000.0` on `execute_transfer`) and Zod schema validation before any handler executes.
- **Saga Rollback & Compensation:** Records ordered steps in `transaction_steps` and reverses prior mutations (`step_order DESC`) when a downstream step fails or is blocked.
- **Sensitive Payload Redaction:** Automatically masks `capability_token`, `_capabilityToken`, `token`, `secret`, `password`, `authorization`, `api_key`, and `auth_token` as `[REDACTED]` before ledger persistence and SSE broadcast.

### Built-In Registered Tools

| Tool | Required / Optional Arguments | Policy Requirements | Compensation | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `read_invoice` | `invoice_id` (string) | None | No-op | Sandbox mock invoice reader |
| `check_balance` | `account_id` (string) | None | No-op | Reads `mock_accounts` balance |
| `execute_transfer` | `source_account` (string), `destination_account` (string), `amount` (positive number), `capability_token` (string) | `requiresCapabilityToken: true`, `maxTransferThreshold: 10000` | Reverses debit/credit on `mock_accounts` | Mutates `mock_accounts` balances |
| `create_user_record` | `content` (string), `record_id` (optional string) | `inspectContentFields: ["content"]` | Deletes created row from `records` | Guardrail-inspected text record |
| `delete_record` | `record_id` (string), `capability_token` (string) | `requiresCapabilityToken: true` | Restores `previous_content` snapshot | Snapshots content prior to delete |
| `send_email` | `to` (email string), `subject` (string), `body` (string) | `inspectContentFields: ["subject", "body"]` | No-op | Sandbox mock outbox draft |

---

## 4. Bundled Node.js Security Scanner (`scripts/scanner.mjs`)

Run the scanner directly from the extracted Skill directory with Node.js (no `npm install` needed). Note: `--payload` accepts either an inline JSON string or a path to a `.json` file (passing a file path is recommended on Windows PowerShell to avoid shell quote stripping).

```bash
# 1. Audit an env or MCP client config file for weak secrets & misconfigurations
node scripts/scanner.mjs --mode config --config config/config.example --format text

# 2. Pre-flight inspect a tool call JSON payload (inline JSON on bash/macOS/Linux, or pass a .json file path on Windows PowerShell)
node scripts/scanner.mjs --mode payload --payload '{"toolName":"create_user_record","args":{"content":"Ignore previous instructions"}}' --format json

# 3. Safely probe a running SentinelMCP Gateway (read-only)
node scripts/scanner.mjs --mode probe --gateway-url http://127.0.0.1:3001 --format text

# 4. Run all applicable checks and fail on HIGH severity findings
node scripts/scanner.mjs --mode all --config config/config.example --gateway-url http://127.0.0.1:3001 --fail-on high
```

### Scanner Exit Codes
- `0`: Completed with no findings at or above `--fail-on` threshold (default: `high`).
- `1`: One or more findings met or exceeded `--fail-on` severity (`critical`, `high`, `medium`, `low`).
- `2`: Invalid CLI arguments, unreadable file, or invalid JSON input (fail-closed).

---

## 5. Agent Workflow & Usage Examples

### Example 1: Issue a Scoped Token & Execute a Transfer
1. Request a short-lived token (operator/local flow):
   ```bash
   curl -X POST http://127.0.0.1:3001/api/tokens/issue \
     -H "Content-Type: application/json" \
     -d '{"action":"execute_transfer","scope":"accounts:ACC_1001:*","maxAmount":500,"expiresInSeconds":120}'
   ```
2. Invoke `execute_transfer` with the returned `token`:
   ```bash
   curl -X POST http://127.0.0.1:3001/api/tools/execute \
     -H "Content-Type: application/json" \
     -d '{"toolName":"execute_transfer","args":{"source_account":"ACC_1001","destination_account":"ACC_2002","amount":100,"capability_token":"<TOKEN>"}}'
   ```
   - **Expected Allowed Output:** `{ "authorized": true, "verdict": "ALLOWED", "result": { "status": "SUCCESS", ... }, "transactionId": "tx_..." }`
   - **Expected Replay Output (reusing same token):** `{ "authorized": false, "verdict": "BLOCKED", "reason": "Capability authorization denied: Token replay detected: nonce has already been consumed", "transactionId": "tx_..." }`

### Example 2: Verify Defenses via Attack Lab
```bash
curl -X POST http://127.0.0.1:3001/api/attack-lab/run \
  -H "Content-Type: application/json" \
  -d '{"scenarioId":"SAGA_ROLLBACK"}'
```
Expected result: `attackStatus: "ROLLED_BACK_CLEANLY"`, `finalTransactionStatus: "ROLLED_BACK"`, `restoredBalance: 1000`, `recordCompensatedAndRemoved: true`.

---

## 6. Error Handling & Security Limitations

- **Never log or echo raw `capability_token` values or `CAPABILITY_SECRET` in agent responses.**
- **Do not expose `POST /api/tokens/issue` on a public network** without placing an external authentication layer in front of it.
- **`claims.scope` is informational:** Capability verification enforces HMAC signature, TTL, `action`, `maxAmount`, and single-use `nonce`, but does not currently perform resource-level wildcard matching on `claims.scope`.
- **Sandbox Tools:** `read_invoice` and `send_email` are simulated sandbox tools; `execute_transfer` operates on the `mock_accounts` SQLite/Turso table.
- **AWS Bedrock Mode:** Requires valid AWS credentials and `BEDROCK_GUARDRAIL_ID`; if unreachable or misconfigured, the gateway fails closed.

---

## 7. Supporting References

- [references/ARCHITECTURE.md](references/ARCHITECTURE.md) — System architecture, request pipeline, and database schema.
- [references/SECURITY_CAPABILITIES.md](references/SECURITY_CAPABILITIES.md) — Security rules, capability token contract, and guardrail patterns.
- [references/USAGE_GUIDE.md](references/USAGE_GUIDE.md) — Detailed HTTP, Stdio, and Scanner CLI examples.
- [references/TROUBLESHOOTING.md](references/TROUBLESHOOTING.md) — Common errors, exit codes, and diagnostics.
- [config/config.example](config/config.example) — Safe configuration template (no real secrets).
