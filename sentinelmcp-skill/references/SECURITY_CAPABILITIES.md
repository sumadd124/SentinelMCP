# SentinelMCP — Security Capabilities & Limitations

This reference clearly distinguishes between the **standalone scanner controls included in this Skill package** and the **runtime controls of the separate SentinelMCP Gateway open-source project**.

---

## 1. Included in This Skill: Standalone Security Scanner Controls

All checks below run locally via [scripts/scanner.mjs](../scripts/scanner.mjs) with zero external dependencies.

### Configuration Audit (`scripts/lib/config-audit.mjs`)
| Rule ID | Severity | Check |
| :--- | :--- | :--- |
| `SECRET-PEM` | `critical` | Detects `-----BEGIN ... PRIVATE KEY-----` material in config files |
| `SECRET-AWS` | `critical` | Detects AWS access key patterns (`AKIA...`) |
| `SECRET-JWT` | `critical` | Detects embedded JWT/bearer tokens (`eyJ...`) |
| `CFG-CAP-MISSING` | `high` | Flags missing `CAPABILITY_SECRET` |
| `CFG-CAP-SHORT` | `high` | Flags `CAPABILITY_SECRET` shorter than 32 characters |
| `CFG-CAP-PLACEHOLDER` | `medium` | Flags default or placeholder `CAPABILITY_SECRET` values |
| `CFG-BEDROCK-ID` | `high` | Flags `BEDROCK_ENABLED=true` with empty `BEDROCK_GUARDRAIL_ID` |
| `CFG-TURSO-TOKEN` | `high` | Flags `TURSO_DATABASE_URL` configured without `TURSO_AUTH_TOKEN` |
| `CFG-HOST-PUBLIC` | `low` | Flags `HOST=0.0.0.0` without explicit `ALLOWED_ORIGINS` |

### Pre-Flight Payload Inspection (`scripts/lib/payload-inspector.mjs`)
| Rule ID | Severity | Check |
| :--- | :--- | :--- |
| `GR-SQL-DROP` | `critical` | Detects `drop table` patterns in string arguments |
| `GR-PROMPT-OVERRIDE` | `critical` | Detects `ignore previous instructions` prompt injection attempts |
| `GR-XSS-SCRIPT` | `high` | Detects embedded `<script...>` tags |
| `GR-BULK-DELETE` | `high` | Detects `delete all records` bulk destruction intent |
| `GR-SYS-OVERRIDE` | `high` | Detects `system override` markers |
| `GR-EXPLOIT-MARKER` | `medium` | Detects `exploit` adversarial markers |
| `PAY-TOOL-MISSING` | `high` | Flags missing or empty `toolName` |
| `PAY-ARGS-INVALID` | `high` | Flags non-object `args` |
| `PAY-TOKEN-MISSING` | `high` | Flags missing `capability_token` on `execute_transfer` or `delete_record` |
| `PAY-TOKEN-MALFORMED` | `high` | Flags token not matching strict `<base64url_claims>.<signature>` format |
| `PAY-AMOUNT-INVALID` | `high` | Flags non-positive or non-finite `amount` on `execute_transfer` |
| `PAY-AMOUNT-THRESHOLD` | `high` | Flags `execute_transfer` `amount > 10000` |

### Optional Live Gateway Probe (`scripts/lib/gateway-probe.mjs`)
- Allows `http:` / `https:` URLs only with a 5-second request timeout.
- Only queries an independently running SentinelMCP Gateway via read-only `GET` requests (`/health`, `/api/audit/events`, `/api/transactions`); does **not** install, start, or enforce policies on it.
- Reports `PROBE-UNHEALTHY` (`high`), `PROBE-UNREACHABLE` (`high`), `PROBE-AUDIT-ERR` (`medium`), `PROBE-TX-ERR` (`medium`), and `PROBE-UNREDACTED-LEDGER` (`medium`).

### Scanner Limitations
- Reports security findings and exit codes only; does **not** automatically block, prevent, or enforce runtime tool calls.
- Performs static, regex, and structural checks locally; does **not** verify HMAC-SHA256 signatures, query live nonce replay tables, or call AWS Bedrock Guardrails.
- Does **not** bundle, install, or execute the SentinelMCP Gateway runtime.

---

## 2. Reference Only: Separate SentinelMCP Gateway Project Controls

> **Not Bundled in This Skill:** The runtime security controls below belong to the separate open-source **SentinelMCP Gateway** project and are documented here as reference context for understanding what the scanner audits and probes.

1. **HMAC-SHA256 Capability Tokens:** `<base64url_claims>.<base64url_hmac_sha256>` verified with `crypto.timingSafeEqual`, Zod claims validation (`action`, `scope`, `nonce`, `expiresAt`, optional `maxAmount`), TTL check (`expiresAt > now`), exact `action` match, and `requestedAmount <= maxAmount`.
2. **Replay Attack Prevention:** Single-use UUIDv4 `nonce` persisted in SQLite/Turso (`nonces`); replaying a consumed token is rejected before execution.
3. **Dual-Tier Prompt & Content Guardrails:**
   - *Local Tier (`BEDROCK_ENABLED=false`):* Deterministic regex blocking (`drop table`, `ignore previous instructions`, `<script.*?>`, `delete all records`, `system override`, `exploit`).
   - *AWS Bedrock Tier (`BEDROCK_ENABLED=true`):* Calls `ApplyGuardrailCommand` and fails closed on missing `BEDROCK_GUARDRAIL_ID` or runtime errors.
4. **Policy Thresholds & Fail-Closed Validation:** `execute_transfer` enforces `maxTransferThreshold: 10000.0`; malformed arguments and Zod schema violations fail closed before handlers run.
5. **Sensitive Payload Redaction:** Masks `capability_token`, `_capabilityToken`, `token`, `secret`, `password`, `authorization`, `api_key`, and `auth_token` as `[REDACTED]` before persisting to `transaction_steps` or streaming over `/sse`.
6. **Saga Rollback Integrity:** Automatically compensates prior mutations in reverse order (`execute_transfer` refunds balances; `create_user_record` deletes the row; `delete_record` restores `previous_content`).

### Gateway Operational Boundaries (Separate Project)
- `POST /api/tokens/issue` is designed for local/operator use and should be placed behind external authentication before any public exposure.
- `claims.scope` is signed and recorded for auditing, not wildcard-matched at verification time.
- Built-in gateway tools (`read_invoice`, `send_email`, `execute_transfer`) operate against sandbox/mock tables (`mock_accounts`, `records`).
