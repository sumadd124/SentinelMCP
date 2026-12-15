# SentinelMCP — Troubleshooting Guide

## 1. Standalone Security Scanner Troubleshooting (Included in This Skill)

### Exit Codes
- **Exit `0`:** Scan completed with no findings at or above `--fail-on` (default: `high`).
- **Exit `1`:** One or more findings met or exceeded `--fail-on`. Review the remediation line for each finding.
- **Exit `2`:** Invalid CLI arguments, missing/unreadable file, malformed JSON input, or unsupported URL protocol (`http:` / `https:` only).

### Common Scanner Errors

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| `[SCANNER_ERROR] Invalid --mode ''` | Missing or unknown `--mode` flag | Pass `--mode config`, `--mode payload`, `--mode probe`, or `--mode all`. |
| `[SCANNER_ERROR] Unexpected token ... in JSON` (on Windows PowerShell) | PowerShell strips double quotes from inline JSON strings | Save the payload to a `.json` file and pass `--payload ./payload.json`. |
| `[SCANNER_ERROR] Configuration file not found` | Incorrect relative or absolute path passed to `--config` | Run from the extracted Skill root (e.g., `--config config/config.example`) or pass an absolute path. |
| `[SCANNER_ERROR] Unsupported protocol` | `--gateway-url` used a non-HTTP scheme (e.g., `file://`) | Use an `http://` or `https://` base URL. |
| `[HIGH] PROBE-UNREACHABLE` | No SentinelMCP Gateway is listening at `--gateway-url` | `--mode probe` is optional and requires an already-running SentinelMCP Gateway instance. Use `--mode config` or `--mode payload` for offline scanning. |
| `[MEDIUM] CFG-CAP-PLACEHOLDER` | Audited file uses a template placeholder for `CAPABILITY_SECRET` | Expected when auditing `config/config.example`. For real deployments, generate a random 64-char hex secret. |

---

## 2. Reference Only: Separate SentinelMCP Gateway Diagnostics

> **Not Bundled in This Skill:** The tables below are reference diagnostics for operators running the separate open-source SentinelMCP Gateway project.

### Gateway Startup Errors

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| `CAPABILITY_SECRET must be at least 32 characters long` | Missing or short `CAPABILITY_SECRET` in `.env` | Generate a 64-char hex secret (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and set it in `.env`. |
| `TURSO_AUTH_TOKEN is required when TURSO_DATABASE_URL is set.` | Remote Turso URL set without auth token | Provide `TURSO_AUTH_TOKEN` or unset `TURSO_DATABASE_URL` to fall back to local SQLite. |
| `Origin not allowed by SentinelMCP CORS policy` | Browser origin not in allowlist | Add the dashboard origin to `ALLOWED_ORIGINS` (comma-separated) in `.env`. |

### Capability Token & Policy Denials

| Error Message | Cause | Resolution |
| :--- | :--- | :--- |
| `Malformed capability token format` | Token missing `.` separator or has >2 segments | Pass the exact `<payload>.<signature>` string issued by the gateway. |
| `Invalid cryptographic capability signature` | Token tampered with or signed with a different `CAPABILITY_SECRET` | Re-issue the token using the active gateway secret. |
| `Token expired` | Current Unix timestamp >= `claims.expiresAt` | Issue a fresh short-lived token. |
| `Token replay detected: nonce has already been consumed` | Single-use token reused | Every privileged tool call requires a newly issued token. |
| `Token action mismatch` | Token issued for a different tool (e.g., `read_invoice` used on `execute_transfer`) | Issue a token whose `action` matches the exact target tool name. |
| `Token amount limit exceeded` / `maxTransferThreshold` | Requested `amount` exceeds `claims.maxAmount` or gateway threshold (`10000`) | Reduce transfer amount or request an appropriately scoped token. |

### AWS Bedrock Fail-Closed Rejections

If `BEDROCK_ENABLED=true`, the separate SentinelMCP Gateway intentionally fails closed when `BEDROCK_GUARDRAIL_ID` is empty or AWS credentials/network fail. For local offline guardrails, set `BEDROCK_ENABLED=false`.
