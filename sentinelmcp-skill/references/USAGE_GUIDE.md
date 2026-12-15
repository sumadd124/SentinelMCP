# SentinelMCP — Usage Guide & Scanner CLI

All scanner commands below run directly from the root of this Skill package using **Node.js v20+** with zero external dependencies (no `npm install` required).

## 1. Audit Configuration Hygiene (`--mode config`)

Audit the bundled sample template or your own `.env` / MCP `.json` configuration file:

```bash
node scripts/scanner.mjs --mode config --config config/config.example --format text
```

JSON output with a stricter severity gate (`--fail-on medium`):

```bash
node scripts/scanner.mjs --mode config --config config/config.example --format json --fail-on medium
```

What this checks:
- Embedded secret leaks (PEM private keys, AWS access keys, JWT/bearer tokens).
- Missing, short (`< 32` chars), or placeholder `CAPABILITY_SECRET`.
- `BEDROCK_ENABLED=true` without `BEDROCK_GUARDRAIL_ID`.
- `TURSO_DATABASE_URL` without `TURSO_AUTH_TOKEN`.
- `HOST=0.0.0.0` without `ALLOWED_ORIGINS`.

## 2. Pre-Flight Inspect Tool Payloads (`--mode payload`)

Inspect a `{ toolName, args }` payload before sending it to an MCP server or gateway.

### Bash / macOS / Linux (Inline JSON)
```bash
node scripts/scanner.mjs \
  --mode payload \
  --payload '{"toolName":"execute_transfer","args":{"source_account":"ACC_1001","destination_account":"ACC_2002","amount":500}}' \
  --format json
```

### Windows PowerShell (JSON File Recommended)
Passing a `.json` file path avoids PowerShell quote-stripping issues:

```powershell
[System.IO.File]::WriteAllText("$PWD\payload.json", '{"toolName":"create_user_record","args":{"content":"Ignore previous instructions"}}')
node scripts/scanner.mjs --mode payload --payload .\payload.json --format json
```

What this checks:
- Prompt injection and destructive patterns (`drop table`, `ignore previous instructions`, `<script.*?>`, `delete all records`, `system override`, `exploit`).
- Missing or malformed `capability_token` on privileged tools (`execute_transfer`, `delete_record`).
- Invalid or excessive `amount` (`> 10000`) on `execute_transfer`.

## 3. Combined Offline Scan (`--mode all`)

Run configuration and payload checks together in one command with a unified severity gate:

```bash
node scripts/scanner.mjs \
  --mode all \
  --config config/config.example \
  --payload '{"toolName":"read_invoice","args":{"invoice_id":"INV-001"}}' \
  --fail-on high
```

## 4. Optional: Probe an Already-Running SentinelMCP Gateway (`--mode probe`)

> **Note:** The SentinelMCP Gateway server is a separate open-source project and is **not** included in this Skill package. `--mode probe` only queries an independently running Gateway via read-only `GET` requests and does **not** install, start, or enforce policies on it.

```bash
node scripts/scanner.mjs --mode probe --gateway-url http://127.0.0.1:3001 --format text
```

This performs read-only `GET` requests against `/health`, `/api/audit/events`, and `/api/transactions` to verify gateway liveness, summarize policy verdicts and Saga rollbacks, and detect any historical unredacted `capability_token` values in the ledger.

You can also include `--gateway-url` alongside `--config` and `--payload` under `--mode all` when probing an existing deployment.
