# SentinelMCP — Security Capabilities & Limitations

## Verified Security Controls

1. **HMAC-SHA256 Capability Tokens:**
   - Format: `<base64url_claims>.<base64url_hmac_sha256>`
   - Verified with `crypto.timingSafeEqual` (constant-time comparison).
   - Claims strictly validated with Zod (`action`, `scope`, `nonce`, `expiresAt`, optional `maxAmount`).
   - Enforces TTL (`expiresAt > now`), exact `action` match, and `requestedAmount <= maxAmount`.
2. **Replay Attack Prevention:**
   - Each token carries a UUIDv4 `nonce` persisted in SQLite/Turso (`nonces`).
   - Reusing an already consumed token is rejected before tool execution.
3. **Dual-Tier Prompt & Content Guardrails:**
   - **Local Tier (`BEDROCK_ENABLED=false`):** Blocks `drop table`, `ignore previous instructions`, `<script.*?>`, `delete all records`, `system override`, and `exploit`.
   - **AWS Bedrock Tier (`BEDROCK_ENABLED=true`):** Calls `ApplyGuardrailCommand` and fails closed on missing `BEDROCK_GUARDRAIL_ID` or runtime errors.
4. **Policy Thresholds & Fail-Closed Validation:**
   - `execute_transfer` enforces `maxTransferThreshold: 10000.0`.
   - Malformed non-object arguments and Zod schema violations fail closed before handlers run.
5. **Sensitive Payload Redaction:**
   - `capability_token`, `_capabilityToken`, `token`, `secret`, `password`, `authorization`, `api_key`, and `auth_token` are masked as `[REDACTED]` before persisting to `transaction_steps`, broadcasting over `/sse`, or rendering in the Forensics UI.
6. **Saga Rollback Integrity:**
   - Multi-step failures automatically compensate prior mutations in reverse order (`execute_transfer` refunds balances; `create_user_record` deletes the temporary row; `delete_record` restores `previous_content`).

## Known Limitations & Operational Boundaries

- **Unauthenticated Token Issuer:** `POST /api/tokens/issue` is intended for local development and controlled operator workflows. Place it behind an external authentication gateway before any public network exposure.
- **`claims.scope` Enforcement:** `scope` is signed and persisted in token claims for auditing, but resource-level wildcard matching on `scope` is not currently enforced at verification time.
- **Sandbox Tools:** `read_invoice` returns static mock invoice data; `send_email` drafts a mock outbox ID without sending real emails; `execute_transfer` mutates `mock_accounts`.
- **AWS Bedrock Live Mode:** Requires valid AWS IAM credentials with `bedrock:ApplyGuardrail` permission and a configured `BEDROCK_GUARDRAIL_ID`.
