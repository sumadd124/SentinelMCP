# SentinelMCP — Security Rules & Enforcement Specification

> **Version:** 1.0.0 (M2 Hardened)
> **Scope:** Gateway (`src/`), MCP Transports (`src/mcp.ts`, `src/transports/stdio.ts`), Ledger (`src/ledger/`), and Dashboard (`packages/dashboard/`).

---

## 1. Capability-Based Authorization Rules

| Rule ID | Rule | Enforcement Location | Failure Mode |
| :--- | :--- | :--- | :--- |
| **SR-CAP-01** | All privileged tools (`requiresCapabilityToken: true`, including `execute_transfer` and `delete_record`) MUST present a signed HMAC-SHA256 capability token. | `src/security/policy.ts` | Fail-closed (`BLOCKED`, logged to `audit_events`) |
| **SR-CAP-02** | Signing secret `CAPABILITY_SECRET` MUST be loaded from environment configuration with minimum length 32 characters; hardcoded fallback secrets are prohibited. | `src/config.ts`, `src/security/capability.ts` | Process exits on startup if missing/short |
| **SR-CAP-03** | Tokens MUST match strict two-segment `<base64url_payload>.<base64url_signature>` structure. Empty, single-part, or multi-dot tokens are rejected. | `src/security/capability.ts` | Fail-closed (`Malformed capability token format`) |
| **SR-CAP-04** | HMAC-SHA256 signatures MUST be verified using `crypto.timingSafeEqual` after length comparison to prevent timing side-channels. | `src/security/capability.ts` | Fail-closed (`Invalid cryptographic capability signature`) |
| **SR-CAP-05** | Decoded token claims MUST satisfy `CapabilityClaimsSchema` (`action`, `scope`, `nonce` ≥ 8 chars, integer `expiresAt`, optional non-negative finite `maxAmount`). | `src/security/capability.ts` | Fail-closed (`Malformed capability token claims payload`) |
| **SR-CAP-06** | Expired tokens (`claims.expiresAt <= Math.floor(Date.now() / 1000)`) MUST be rejected regardless of signature validity. | `src/security/capability.ts` | Fail-closed (`Token expired`) |
| **SR-CAP-07** | Token `claims.action` MUST exactly equal the invoked tool name. Cross-tool token reuse is prohibited. | `src/security/capability.ts` | Fail-closed (`Token action mismatch`) |
| **SR-CAP-08** | When `requestedAmount` is supplied, it MUST be finite, non-negative, and `<= claims.maxAmount` (if `maxAmount` is present). | `src/security/capability.ts` | Fail-closed (`Token amount limit exceeded`) |
| **SR-CAP-09** | Every token `claims.nonce` is single-use and persisted atomically to the `nonces` table in SQLite/Turso. Replayed nonces MUST be rejected. | `src/security/capability.ts`, `src/ledger/database.ts` | Fail-closed (`Token replay detected`) |

---

## 2. Content Guardrail & Policy Rules

| Rule ID | Rule | Enforcement Location | Failure Mode |
| :--- | :--- | :--- | :--- |
| **SR-POL-01** | Tool arguments MUST be a non-null plain JSON object before policy evaluation. | `src/security/policy.ts`, `src/index.ts` | Fail-closed (`Malformed payload`) |
| **SR-POL-02** | Transfer tools declaring `maxTransferThreshold` MUST reject any non-finite, non-positive, or above-threshold `amount` before execution. | `src/security/policy.ts` | Fail-closed (`maxTransferThreshold`) |
| **SR-POL-03** | Tools declaring `inspectContentFields` MUST pass concatenated field content through the active `guardrailProvider` before execution. | `src/security/policy.ts`, `src/security/guardrail.ts` | Fail-closed (`GUARDRAIL_INTERVENED`) |
| **SR-POL-04** | In local mode (`BEDROCK_ENABLED=false`), `LocalDemoGuardrailProvider` blocks SQL destruction (`drop table`), prompt override (`ignore previous instructions`, `system override`), XSS (`<script.*?>`), bulk deletion (`delete all records`), and exploit markers (`exploit`). | `src/security/guardrail.ts` | Fail-closed (`LOCAL_DEMO`) |
| **SR-POL-05** | In AWS Bedrock mode (`BEDROCK_ENABLED=true`), missing `BEDROCK_GUARDRAIL_ID` or Bedrock runtime exceptions MUST fail closed. | `src/security/guardrail.ts` | Fail-closed (`AWS_BEDROCK`) |
| **SR-POL-06** | All tool arguments executed via HTTP (`/api/tools/execute`) or Stdio (`src/transports/stdio.ts`) MUST pass the tool's Zod schema (`tool.schema.safeParse`) before reaching `tool.handler`. | `src/index.ts`, `src/transports/stdio.ts` | Fail-closed (`Malformed tool payload`) |

---

## 3. Data Redaction, Telemetry & Transport Rules

| Rule ID | Rule | Enforcement Location | Behavior |
| :--- | :--- | :--- | :--- |
| **SR-RED-01** | Sensitive keys (`capability_token`, `_capabilityToken`, `token`, `secret`, `password`, `authorization`, `apiKey`, `api_key`, `authToken`, `auth_token`) MUST be redacted to `[REDACTED]` before persisting to `transaction_steps`. | `src/security/redact.ts`, `src/ledger/transactions.ts` | Preserves non-sensitive fields required for Saga compensation |
| **SR-RED-02** | All SSE telemetry events broadcast via `broadcaster.broadcast()` MUST redact sensitive keys inside `params`. | `src/telemetry/events.ts` | Prevents live token leakage over `/sse` |
| **SR-RED-03** | The Dashboard Forensics UI MUST defensively redact sensitive payload keys when rendering historical or live `input_payload` / `output_payload`. | `packages/dashboard/src/app/forensics/page.tsx` | Protects against historical unredacted DB rows |
| **SR-NET-01** | HTTP & SSE CORS MUST enforce an explicit allowlist (`localhost`, `127.0.0.1`, `https://sentinel-mcp-chi.vercel.app`, and `ALLOWED_ORIGINS` env var) instead of reflecting arbitrary origins. | `src/index.ts` | Rejects disallowed origins |
| **SR-TX-01** | Any blocked downstream step or handler exception inside a multi-step transaction MUST trigger `SagaRollbackEngine.rollbackTransaction()` in reverse `step_order DESC`. | `src/ledger/rollback.ts`, `src/ledger/transactions.ts` | Marks compensated steps `COMPENSATED` and transaction `ROLLED_BACK` |
| **SR-TR-01** | Stdio MCP transport MUST enforce the same `PolicyEnforcer`, `TransactionLedger`, and Zod schema validation pipeline as `src/mcp.ts` and HTTP, accepting `capability_token` (with `_capabilityToken` backward-compatible alias). | `src/transports/stdio.ts` | Unified security posture across all transports |

---

## 4. Operational Security Boundaries

- **`POST /api/tokens/issue`:** Intended for local development, controlled operator studios, or upstream authenticated orchestrators. Do **not** expose `/api/tokens/issue` on an unauthenticated public network without placing an identity/authentication proxy in front of it.
- **Secrets Hygiene:** `.env` and `packages/dashboard/.env.local` are excluded from documentation, logs, and Skill packages. Only `.env.example` / `config.example` templates with placeholder values may be distributed.
