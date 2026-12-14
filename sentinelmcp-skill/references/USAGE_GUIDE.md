# SentinelMCP — Usage Guide & Scanner CLI

## 1. Running the Bundled Node.js Security Scanner

The scanner (`scripts/scanner.mjs`) requires only **Node.js v20+** (no `npm install`).

### Audit Configuration Hygiene
```bash
node scripts/scanner.mjs --mode config --config config/config.example --format text
```
Checks for missing/short/placeholder `CAPABILITY_SECRET`, embedded private keys or tokens, `BEDROCK_ENABLED=true` without `BEDROCK_GUARDRAIL_ID`, `TURSO_DATABASE_URL` without `TURSO_AUTH_TOKEN`, and public `0.0.0.0` binding without `ALLOWED_ORIGINS`.

### Pre-Flight Inspect Tool Payloads
```bash
node scripts/scanner.mjs \
  --mode payload \
  --payload '{"toolName":"execute_transfer","args":{"source_account":"ACC_1001","destination_account":"ACC_2002","amount":500}}' \
  --format json
```
Flags prompt injection patterns, missing/malformed `capability_token` on privileged tools, and `maxTransferThreshold` violations before calling the gateway.

### Probe a Live SentinelMCP Gateway (Read-Only)
```bash
node scripts/scanner.mjs --mode probe --gateway-url http://127.0.0.1:3001 --format text
```
Queries `GET /health`, `GET /api/audit/events`, and `GET /api/transactions` to verify gateway liveness, summarize verdicts/rollbacks, and verify ledger token redaction.

### Combined Scan with Severity Gate
```bash
node scripts/scanner.mjs \
  --mode all \
  --config .env.example \
  --payload '{"toolName":"read_invoice","args":{"invoice_id":"INV-001"}}' \
  --gateway-url http://127.0.0.1:3001 \
  --fail-on high
```

## 2. Calling the SentinelMCP HTTP API

### Health Check
```bash
curl http://127.0.0.1:3001/health
```

### Run Built-In Attack Lab Verification Scenarios
Available `scenarioId` values: `TOKEN_REPLAY`, `UNAUTHORIZED_ACCESS`, `EXPIRED_TOKEN`, `SAGA_ROLLBACK`.
```bash
curl -X POST http://127.0.0.1:3001/api/attack-lab/run \
  -H "Content-Type: application/json" \
  -d '{"scenarioId":"TOKEN_REPLAY"}'
```

### Execute a Guardrail-Protected Tool
```bash
curl -X POST http://127.0.0.1:3001/api/tools/execute \
  -H "Content-Type: application/json" \
  -d '{"toolName":"create_user_record","args":{"content":"Quarterly audit memo"}}'
```
