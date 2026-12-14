# SentinelMCP — Verified Feature Status Matrix

> **Audit Basis:** Direct source inspection and automated test execution against repository commit `1f1fad7`.
> **Legend:**
> - **IMPLEMENTED** — Real logic implemented and wired into execution paths.
> - **PARTIALLY IMPLEMENTED** — Core mechanism exists, but has verified gaps or missing enforcement edges (tracked for M2).
> - **SIMULATED / MOCK** — Intentional sandbox/demo data or static UI placeholder.
> - **NOT IMPLEMENTED** — Referenced in docs/types/historical notes but absent from current codebase.

---

## 1. Security Controls

| Feature / Security Mechanism | Status | Automated Test | Source Reference | Notes / Gaps Verified |
| :--- | :--- | :--- | :--- | :--- |
| **HMAC-SHA256 Capability Token Issuance** | IMPLEMENTED | Yes (`tests/capability.test.ts`, `tests/attack-lab.test.ts`) | `src/security/capability.ts` (`issueCapabilityToken`) | Issues `base64url(claims).hmac_sha256` with UUIDv4 nonce and Unix `expiresAt`. |
| **Constant-Time Signature Verification** | IMPLEMENTED | Yes (`tests/capability.test.ts`) | `src/security/capability.ts` (`verifyCapabilityToken`) | Uses `crypto.timingSafeEqual` on signature buffers. |
| **Single-Use Nonce Replay Prevention** | IMPLEMENTED | Yes (`tests/capability.test.ts`, `tests/attack-lab.test.ts`) | `src/security/capability.ts`, `src/ledger/database.ts` (`nonces` table) | Persists consumed nonces in SQLite/Turso; rejects duplicates. |
| **Token Expiration (TTL) Rejection** | IMPLEMENTED | Yes (`tests/capability.test.ts`, `tests/attack-lab.test.ts`) | `src/security/capability.ts` (L86–89) | Rejects when `claims.expiresAt <= currentTimestamp`. |
| **Action Binding Authorization** | IMPLEMENTED | Yes (`tests/capability.test.ts`, `tests/attack-lab.test.ts`) | `src/security/capability.ts` (L91–98) | Rejects when `claims.action !== expectedAction`. |
| **Token `maxAmount` Ceiling Check** | IMPLEMENTED | Indirect (`tests/attack-lab.test.ts`) | `src/security/capability.ts` (L100–111) | Enforces `requestedAmount <= claims.maxAmount`; needs dedicated negative unit test in M2. |
| **Malformed Token / Claims Fail-Closed Validation** | PARTIALLY IMPLEMENTED | No | `src/security/capability.ts` (L55–83) | Checks `includes(".")` and JSON parse, but does not verify exact 2-part split or validate decoded claim types (`nonce`, `expiresAt`, `action`, `scope`). Remediate in M2. |
| **Policy `maxTransferThreshold` Enforcement** | NOT IMPLEMENTED | No | `src/security/policy.ts`, `src/tools/handlers.ts` (L71) | Declared on `execute_transfer` policy (`10000.0`), not checked in `PolicyEnforcer.evaluate()`. Remediate in M2. |
| **Token `scope` Enforcement** | NOT IMPLEMENTED | No | `src/security/capability.ts` | Stored in token claims, not checked during verification. Document or enforce in M2. |
| **Local Deterministic Prompt Guardrail** | IMPLEMENTED | Yes (`tests/policy.test.ts`, `tests/attack-lab.test.ts`) | `src/security/guardrail.ts` (`LocalDemoGuardrailProvider`) | 6 regex rules (`drop table`, `ignore previous instructions`, `<script.*?>`, `delete all records`, `system override`, `exploit`). |
| **AWS Bedrock Guardrails Integration** | IMPLEMENTED (untested live) | No | `src/security/guardrail.ts` (`BedrockGuardrailProvider`) | Calls `ApplyGuardrailCommand` when `BEDROCK_ENABLED=true`; fails closed on missing ID or runtime error. Requires AWS credentials for live test. |
| **Sensitive Ledger Payload Filtering** | NOT IMPLEMENTED | No | `src/ledger/transactions.ts` (L39), `src/index.ts` (L164, L181, L213) | Raw `capability_token` is currently persisted in `transaction_steps.input_payload` and broadcast in SSE `params`. Remediate in M2. |
| **Forensic UI Token Redaction** | NOT IMPLEMENTED | No | `packages/dashboard/src/app/forensics/page.tsx` (L249) | Currently renders `step.input_payload` verbatim. Remediate in M2. |
| **CORS Origin Restriction** | PARTIALLY IMPLEMENTED | No | `src/index.ts` (L25–29, L749–752) | `src/index.ts` reflects any origin (`origin: true`, `credentials: true`); `src/server.ts` has localhost restriction but is unused. Remediate in M2. |

---

## 2. Transaction Integrity & Protocol Transports

| Feature | Status | Automated Test | Source Reference | Notes / Gaps Verified |
| :--- | :--- | :--- | :--- | :--- |
| **Saga Transaction Ledger** | IMPLEMENTED | Yes (`tests/transactions.test.ts`, `tests/attack-lab.test.ts`) | `src/ledger/transactions.ts`, `src/ledger/database.ts` | Persists `transactions` and ordered `transaction_steps` in SQLite/Turso. |
| **Reverse Saga Rollback & Compensation** | IMPLEMENTED | Yes (`tests/transactions.test.ts`, `tests/attack-lab.test.ts`) | `src/ledger/rollback.ts` (`SagaRollbackEngine`) | Reverses `SUCCESS` steps in `step_order DESC`; verified on `execute_transfer` and `create_user_record`. |
| **Official MCP Server Adapter** | IMPLEMENTED | Yes (`tests/mcp.integration.test.ts`) | `src/mcp.ts` (`createMcpServer`) | Wraps all registered tools with `PolicyEnforcer`, `TransactionLedger`, and SSE telemetry. |
| **Stdio MCP Transport** | PARTIALLY IMPLEMENTED | No | `src/transports/stdio.ts`, `src/transports/stdio-runner.ts` | Works for `listTools`/`callTool`, but reads `_capabilityToken` instead of `capability_token` and skips `PolicyEnforcer` audit logging & Saga ledger. Remediate in M2. |
| **Fastify HTTP & SSE Telemetry Server** | IMPLEMENTED | Yes (`tests/attack-lab.test.ts`) | `src/index.ts` | Serves REST APIs + `/sse` live event stream. |
| **CLI Runner (`sentinelmcp [stdio \| http]`)** | IMPLEMENTED | No (build verified) | `src/cli.ts`, `package.json` (`bin`) | Compiles cleanly to `dist/cli.js`. |

---

## 3. Built-in Sandbox Tools (`src/tools/handlers.ts`)

| Tool Name | Status | Policy Controls | Compensation | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `read_invoice` | SIMULATED / MOCK | None (`requiresCapabilityToken: false`) | No-op (read-only) | Returns static mock invoice ($1500.0, Acme Cloud Services). |
| `check_balance` | IMPLEMENTED (Mock DB) | None (`requiresCapabilityToken: false`) | No-op (read-only) | Queries `mock_accounts` table in SQLite/Turso. |
| `execute_transfer` | IMPLEMENTED (Mock DB) | `requiresCapabilityToken: true`, `maxTransferThreshold: 10000.0` (unenforced) | Reverses debit/credit on `mock_accounts` | Mutates `mock_accounts` balances; verified by Saga rollback tests. |
| `create_user_record` | IMPLEMENTED (DB) | `inspectContentFields: ["content"]` | Deletes inserted row from `records` | Persists record in `records` table; verified by policy and Saga tests. |
| `delete_record` | IMPLEMENTED (DB) | `requiresCapabilityToken: true` | Restores `previous_content` snapshot to `records` | Snapshots prior content before deletion. |
| `send_email` | SIMULATED / MOCK | `inspectContentFields: ["subject", "body"]` | No-op comment | Generates mock `EMAIL-*` draft ID; does not send real email. |

---

## 4. Next.js Dashboard (`packages/dashboard/`)

| Page / Component | Route | Status | Data Source |
| :--- | :--- | :--- | :--- |
| **Overview / Home** | `/` | IMPLEMENTED | Static architectural overview + navigation links. |
| **Security Stream** | `/security-stream` | IMPLEMENTED | Live SSE stream (`/sse`) via `useTelemetry`. |
| **Security Analytics** | `/security-analytics` | PARTIALLY IMPLEMENTED | Bottom section uses live `/api/audit/events` & `/api/transactions`; top `SecurityAnalytics.tsx` cards are **SIMULATED / HARDCODED** (`1,248`, `1,112`, `136`, `42`). |
| **Capability Token Studio** | `/capability-tokens` | IMPLEMENTED | Live `POST /api/tokens/issue` backend signing. |
| **Attack Lab & Simulations** | `/attack-lab` | IMPLEMENTED | Live `POST /api/attack-lab/run` executing 4 real backend scenarios. |
| **Forensics & Incident Timeline** | `/forensics` | PARTIALLY IMPLEMENTED | Top transaction/step inspector & audit log are live SQLite-backed; `ForensicsTimeline.tsx` is a **SIMULATED / STATIC** reference timeline; input payloads are not yet redacted. |
| **Risk Intelligence Matrix** | `/risk-intelligence` | PARTIALLY IMPLEMENTED | Tool risk scores in `RiskIntelligence.tsx` are static metadata; latest intercepted threat card reads live `audit_events`. |
| **Persisted Security Ledger** | `/security-ledger` | IMPLEMENTED | Live `/api/audit/events` and `/api/transactions` (with verdict filter). |
| **Privacy Policy** | `/privacy-policy` | IMPLEMENTED | Static documentation page. |
