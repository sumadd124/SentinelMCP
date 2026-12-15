---
name: sentinelmcp-security-scanner
description: Self-contained, zero-dependency Node.js security scanner for Model Context Protocol (MCP) configurations, tool call payloads, and optional read-only probing of an existing SentinelMCP Gateway. Use when auditing .env or MCP JSON configs for leaked secrets and misconfigurations, pre-flight inspecting tool payloads for prompt injection, missing/malformed capability tokens, or transfer threshold violations, or probing an already-running SentinelMCP Gateway's health and ledger redaction posture.
version: 1.0.0
---

# SentinelMCP Security Scanner & Hardening Skill

This Skill provides a **self-contained, zero-dependency Node.js security scanner** (`scripts/scanner.mjs`) for auditing Model Context Protocol (MCP) configurations, pre-flight screening AI agent tool payloads, and optionally performing read-only posture checks against an already-running SentinelMCP Gateway.

All executable code required by this Skill is bundled inside this package under `scripts/`. No external repository clone, no `npm install`, and no third-party packages are required.

> **Scope Note:** This Skill bundles the standalone security scanner only. The **SentinelMCP Gateway** runtime server (HTTP/SSE/Stdio transports, token issuer, SQLite/Turso ledger, and Saga rollback engine) is a separate open-source project and is **not** included in this Skill package.

---

## 1. What the Scanner Does

The bundled CLI (`scripts/scanner.mjs`) supports four scan modes across three self-contained library modules:

1. **Configuration Hygiene Audit (`--mode config`, [scripts/lib/config-audit.mjs](scripts/lib/config-audit.mjs)):**
   - Parses `.env` / dotenv files and MCP client `.json` configs (supporting top-level `env` and `mcpServers.*.env`).
   - Detects embedded secrets: PEM private keys (`SECRET-PEM`), AWS access keys (`SECRET-AWS`), and JWT/bearer tokens (`SECRET-JWT`).
   - Validates `CAPABILITY_SECRET` presence (`CFG-CAP-MISSING`), minimum 32-character length (`CFG-CAP-SHORT`), and placeholder detection (`CFG-CAP-PLACEHOLDER`).
   - Flags `BEDROCK_ENABLED=true` without `BEDROCK_GUARDRAIL_ID` (`CFG-BEDROCK-ID`), `TURSO_DATABASE_URL` without `TURSO_AUTH_TOKEN` (`CFG-TURSO-TOKEN`), and `HOST=0.0.0.0` without `ALLOWED_ORIGINS` (`CFG-HOST-PUBLIC`).
   - Never prints raw secret values in findings.

2. **Pre-Flight Tool Payload Inspection (`--mode payload`, [scripts/lib/payload-inspector.mjs](scripts/lib/payload-inspector.mjs)):**
   - Validates `{ toolName, args }` JSON structure (`PAY-TOOL-MISSING`, `PAY-ARGS-INVALID`).
   - Recursively scans string arguments for prompt injection and destructive patterns: `drop table` (`GR-SQL-DROP`), `ignore previous instructions` (`GR-PROMPT-OVERRIDE`), `<script.*?>` (`GR-XSS-SCRIPT`), `delete all records` (`GR-BULK-DELETE`), `system override` (`GR-SYS-OVERRIDE`), and `exploit` (`GR-EXPLOIT-MARKER`).
   - Checks privileged tools (`execute_transfer`, `delete_record`) for presence (`PAY-TOKEN-MISSING`) and `<base64url_claims>.<signature>` format (`PAY-TOKEN-MALFORMED`) of `capability_token` / `_capabilityToken`.
   - Validates `execute_transfer` amounts are positive finite numbers (`PAY-AMOUNT-INVALID`) within the `10000` ceiling (`PAY-AMOUNT-THRESHOLD`).

3. **Optional Read-Only Gateway Probe (`--mode probe`, [scripts/lib/gateway-probe.mjs](scripts/lib/gateway-probe.mjs)):**
   - For users who already operate an independently running SentinelMCP Gateway instance, safely queries read-only `GET` endpoints (`/health`, `/api/audit/events`, `/api/transactions`) with a 5-second timeout and `http:`/`https:` URL validation. It only queries an independently running Gateway and does **not** install, start, or enforce policies on it.
   - Reports gateway liveness (`PROBE-UNHEALTHY`, `PROBE-UNREACHABLE`), audit event and blocked counts, Saga rollback counts, and checks `/api/transactions` for historical unredacted `capability_token` values (`PROBE-UNREDACTED-LEDGER`).

4. **Combined Scan (`--mode all`):**
   - Runs any combination of `--config`, `--payload`, and optional `--gateway-url` in a single pass with a unified severity gate.

---

## 2. Prerequisites

- **Node.js:** v20+ (v22+ recommended) — required for built-in `fetch`, `AbortController`, and native ESM (`.mjs`).
- **Dependencies:** None. The scanner uses only built-in Node.js modules (`node:fs`, `node:path`, `node:url`, and global `fetch`). Do not run `npm install`.

---

## 3. Running the Bundled Scanner

Run commands directly from the root of this extracted Skill directory:

```bash
# Show CLI help
node scripts/scanner.mjs --help

# 1. Audit the bundled sample config (or your own .env / MCP .json config)
node scripts/scanner.mjs --mode config --config config/config.example --format text

# 2. Pre-flight inspect a tool call JSON payload (bash / macOS / Linux)
node scripts/scanner.mjs --mode payload --payload '{"toolName":"create_user_record","args":{"content":"Ignore previous instructions"}}' --format json

# 2b. On Windows PowerShell, passing a .json file path is recommended to avoid quote stripping:
node scripts/scanner.mjs --mode payload --payload ./sample-payload.json --format json

# 3. Combined offline audit (config + payload) with severity gate
node scripts/scanner.mjs --mode all --config config/config.example --payload '{"toolName":"read_invoice","args":{"invoice_id":"INV-001"}}' --fail-on high

# 4. Optional: Read-only probe against an already-running SentinelMCP Gateway
node scripts/scanner.mjs --mode probe --gateway-url http://127.0.0.1:3001 --format text
```

---

## 4. Command-Line Arguments

| Flag | Required | Values / Description |
| :--- | :--- | :--- |
| `--mode <mode>` | Yes | `config`, `payload`, `probe`, or `all` |
| `--config <path>` | With `config` (optional with `all`) | Path to `.env`, `.env.example`, or MCP `.json` config file |
| `--payload <json\|path>` | With `payload` (optional with `all`) | Inline JSON string or path to a `.json` file with `{ "toolName": "...", "args": { ... } }` |
| `--gateway-url <url>` | With `probe` (optional with `all`) | Base URL of an already-running SentinelMCP Gateway (`http:` or `https:` only) |
| `--format <format>` | No | `text` (default) or `json` |
| `--fail-on <severity>` | No | Minimum severity that triggers exit code `1`: `low`, `medium`, `high` (default), or `critical` |
| `--help`, `-h` | No | Print usage and exit `0` |

When `--mode all` is used, at least one of `--config`, `--payload`, or `--gateway-url` must be provided.

---

## 5. Expected Output & Exit Codes

### Text Output Example (`--mode config --config config/config.example --format text`)
```text
=== SentinelMCP Security Scanner v1.0.0 ===
Mode: config | Threshold: HIGH | Status: PASS
Total Findings: 1 (Failing: 0)

[MEDIUM] CFG-CAP-PLACEHOLDER (capability-auth): CAPABILITY_SECRET appears to be a default or placeholder value.
  Remediation: Replace the placeholder with a unique cryptographically random secret before deployment.
```

### JSON Output Structure (`--format json`)
```json
{
  "scanner": "sentinelmcp-security-scanner",
  "version": "1.0.0",
  "timestamp": "2026-12-15T00:00:00.000Z",
  "mode": "payload",
  "failOn": "high",
  "results": {
    "payload": {
      "toolName": "create_user_record",
      "findings": [
        {
          "id": "GR-PROMPT-OVERRIDE",
          "severity": "critical",
          "category": "guardrail",
          "message": "Prompt injection instruction override detected in field 'content'.",
          "remediation": "This scanner reports findings but does not enforce runtime blocking. Sanitize or reject untrusted input before passing it to an MCP tool."
        }
      ]
    }
  },
  "findings": [
    {
      "id": "GR-PROMPT-OVERRIDE",
      "severity": "critical",
      "category": "guardrail",
      "message": "Prompt injection instruction override detected in field 'content'.",
      "remediation": "This scanner reports findings but does not enforce runtime blocking. Sanitize or reject untrusted input before passing it to an MCP tool."
    }
  ],
  "summary": {
    "totalFindings": 1,
    "failingFindings": 1,
    "status": "FAIL"
  }
}
```

### Exit Codes
- **`0` (PASS):** Scan completed with no findings at or above `--fail-on` severity (default: `high`).
- **`1` (FAIL):** One or more findings met or exceeded `--fail-on` severity.
- **`2` (ERROR):** Invalid CLI arguments, missing/unreadable file, invalid JSON input, or unsupported URL protocol (fail-closed).

---

## 6. Limitations & Operational Boundaries

- **Standalone Scanner Only (No Runtime Enforcement):** This Skill reports security findings and exit codes only. It does **not** automatically block, prevent, or enforce runtime tool calls, and it does not bundle, install, or start the SentinelMCP Gateway server, token issuer, SQLite/Turso ledger, or Saga rollback engine.
- **Deterministic Local Checks:** `--mode config` and `--mode payload` perform static and regex-based pre-flight checks locally. They do **not** cryptographically verify HMAC-SHA256 signatures, check live single-use nonce replay state, or call AWS Bedrock Guardrails.
- **Built-In Tool Policy Assumptions:** Payload privilege checks target `execute_transfer` and `delete_record`, and the transfer threshold check flags amounts exceeding `10000` on `execute_transfer`. Custom tool names are still scanned for prompt injection and schema structure.
- **Optional Read-Only Live Probe:** `--mode probe` only queries an independently running SentinelMCP Gateway via read-only `GET` requests and does **not** install, start, or enforce policies on it. If no gateway is running at that URL, it reports `PROBE-UNREACHABLE` (`high`).
- **Secret Hygiene:** Never echo raw `CAPABILITY_SECRET` values, private keys, or live `capability_token` strings in agent responses or logs.

---

## 7. Package Contents & Supporting References

- [scripts/scanner.mjs](scripts/scanner.mjs) — Standalone zero-dependency CLI entrypoint.
- [scripts/lib/config-audit.mjs](scripts/lib/config-audit.mjs) — `.env` and MCP JSON configuration auditor.
- [scripts/lib/payload-inspector.mjs](scripts/lib/payload-inspector.mjs) — Pre-flight tool payload and guardrail inspector.
- [scripts/lib/gateway-probe.mjs](scripts/lib/gateway-probe.mjs) — Optional read-only live gateway probe.
- [config/config.example](config/config.example) — Safe sample configuration template (no real secrets) for testing `--mode config`.
- [references/USAGE_GUIDE.md](references/USAGE_GUIDE.md) — Detailed scanner CLI examples and workflows.
- [references/SECURITY_CAPABILITIES.md](references/SECURITY_CAPABILITIES.md) — Scanner detection rules and separate Gateway security reference.
- [references/ARCHITECTURE.md](references/ARCHITECTURE.md) — Scanner module architecture and separate Gateway architecture reference.
- [references/TROUBLESHOOTING.md](references/TROUBLESHOOTING.md) — Scanner exit codes, troubleshooting, and separate Gateway diagnostics reference.
