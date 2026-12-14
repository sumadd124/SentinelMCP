# SentinelMCP — Verified Evidence Map

> **Purpose:** Links every security and functional claim about SentinelMCP to verifiable source code, automated tests, execution logs, and screenshots.
> **Verification Rule:** No claim is marked `VERIFIED` without direct code inspection and/or captured command output.

---

## 1. Security Claims → Evidence Matrix

| Claim ID | Claim | Verification Status | Implementation Evidence | Automated Test Evidence | Captured Artifact / Log |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | Sensitive tools (`execute_transfer`, `delete_record`) require cryptographically signed HMAC-SHA256 capability tokens. | **VERIFIED** | `src/security/capability.ts` (`issueCapabilityToken`, `verifyCapabilityToken`), `src/security/policy.ts` (L42–62), `src/tools/handlers.ts` (L70, L168) | `tests/capability.test.ts` (Test 1), `tests/attack-lab.test.ts` (Scenarios A–C) | `docs/evidence/test-results/vitest-m1-baseline.json`, `docs/evidence/logs/vitest-m1-baseline.log` |
| **SEC-02** | Capability token signatures are verified in constant time to prevent timing side-channels. | **VERIFIED** | `src/security/capability.ts` (L62–75: `crypto.timingSafeEqual`) | `tests/capability.test.ts` (Test 1) | `docs/evidence/logs/vitest-m1-baseline.log` |
| **SEC-03** | Single-use UUIDv4 nonces persisted in SQLite/Turso prevent token replay attacks. | **VERIFIED** | `src/security/capability.ts` (L114–134), `src/ledger/database.ts` (`nonces` table) | `tests/capability.test.ts` (Test 2), `tests/attack-lab.test.ts` (Scenario A: `TOKEN_REPLAY`) | `docs/evidence/test-results/vitest-m1-baseline.json` |
| **SEC-04** | Expired capability tokens are rejected even with valid HMAC signatures and unused nonces. | **VERIFIED** | `src/security/capability.ts` (L85–89) | `tests/capability.test.ts` (Test 4), `tests/attack-lab.test.ts` (Scenario C: `EXPIRED_TOKEN`) | `docs/evidence/test-results/vitest-m1-baseline.json` |
| **SEC-05** | Capability tokens are bound to a specific tool `action` and cannot be used for unauthorized tools. | **VERIFIED** | `src/security/capability.ts` (L91–98) | `tests/capability.test.ts` (Test 3), `tests/attack-lab.test.ts` (Scenario B: `UNAUTHORIZED_ACCESS`) | `docs/evidence/test-results/vitest-m1-baseline.json` |
| **SEC-06** | Prompt injection, SQL destruction, and script payloads are blocked before tool execution. | **VERIFIED (Local Tier)** | `src/security/guardrail.ts` (`LocalDemoGuardrailProvider`), `src/security/policy.ts` (L24–40) | `tests/policy.test.ts` (Tests 1–2), `tests/attack-lab.test.ts` (Scenarios B & D) | `docs/evidence/test-results/vitest-m1-baseline.json` |
| **SEC-07** | AWS Bedrock Guardrails fail closed when misconfigured or unreachable. | **CODE VERIFIED (No Live AWS Test)** | `src/security/guardrail.ts` (`BedrockGuardrailProvider`, L65–109) | None (requires mocked or live AWS client; planned for M2) | Code inspection of `src/security/guardrail.ts` |
| **SEC-08** | Failed or blocked multi-step plans trigger reverse-order Saga compensation restoring DB state. | **VERIFIED** | `src/ledger/transactions.ts`, `src/ledger/rollback.ts` (`SagaRollbackEngine`), `src/tools/handlers.ts` (compensations) | `tests/transactions.test.ts` (Test 1), `tests/attack-lab.test.ts` (Scenario D: `SAGA_ROLLBACK`) | `docs/evidence/test-results/vitest-m1-baseline.json` |
| **SEC-09** | Security verdicts are persisted in `audit_events` and exposed to the dashboard & APIs. | **VERIFIED** | `src/security/policy.ts` (L68–73), `src/index.ts` (`/api/audit/events`, `/api/transactions`) | `tests/attack-lab.test.ts` (L62–76) | `docs/evidence/logs/vitest-m1-baseline.log` |
| **SEC-10** | Official MCP clients can discover and invoke tools through SentinelMCP. | **VERIFIED (Discovery)** | `src/mcp.ts` (`createMcpServer`) | `tests/mcp.integration.test.ts` (Test 1) | `docs/evidence/test-results/vitest-m1-baseline.json` |
| **SEC-11** | Sensitive capability tokens are filtered/redacted from persisted ledger payloads, SSE events, and Forensics UI. | **VERIFIED (M2)** | `src/security/redact.ts`, `src/ledger/transactions.ts`, `src/telemetry/events.ts`, `packages/dashboard/src/app/forensics/page.tsx` | `tests/security-hardening.test.ts` (Test 4) | `docs/evidence/test-results/vitest-m2-regression.json` |
| **SEC-12** | Malformed token payloads and invalid tool inputs fail closed cleanly. | **VERIFIED (M2)** | `src/security/capability.ts` (`CapabilityClaimsSchema`), `src/security/policy.ts`, `src/index.ts` (`tool.schema.safeParse`), `src/transports/stdio.ts` | `tests/security-hardening.test.ts` (Tests 1–3, 5) | `docs/evidence/test-results/vitest-m2-regression.json` |

---

## 2. Build & Verification Baseline (M1)

| Check | Command | Result | Evidence File |
| :--- | :--- | :--- | :--- |
| **Automated Test Suite (Sequential)** | `npx vitest run --no-file-parallelism --testTimeout=15000` | **PASS (5/5 files, 9/9 tests)** | `docs/evidence/test-results/vitest-m1-baseline.json`, `docs/evidence/logs/vitest-m1-baseline.log` |
| **Automated Test Suite (Default Parallel)** | `npm test` | **FAIL (Timeout under parallel DB contention)** | Captured during M1 audit; fix scheduled in M2 (`vitest.config.ts`) |
| **Gateway TypeScript Build** | `npm run build:gateway` (`tsc -p tsconfig.json`) | **PASS (exit code 0)** | `docs/evidence/logs/build-gateway-m1.log` |
| **Dashboard Production Build** | `npm run build:dashboard` (`next build`) | **FAIL (Google Fonts offline fetch + Next.js 16.4.2 advisory)** | `docs/evidence/logs/build-dashboard-m1.log` |

---

## 3. Evidence Artifacts Directory Index

- `docs/evidence/architecture/ARCHITECTURE.md` — Architecture diagrams, request pipeline, DB schema, and verified limitations.
- `docs/evidence/FEATURE_STATUS.md` — Granular feature implementation vs. simulation matrix.
- `docs/evidence/test-results/vitest-m1-baseline.json` — Machine-readable Vitest JSON report (9/9 passing).
- `docs/evidence/logs/vitest-m1-baseline.log` — Full console output of M1 baseline test execution.
- `docs/evidence/logs/build-gateway-m1.log` — Gateway `tsc` build output.
- `docs/evidence/screenshots/01-dashboard-overview.png` — Live Dashboard Home / Overview (`https://sentinel-mcp-chi.vercel.app/`).
- `docs/evidence/screenshots/02-attack-lab.png` — Live Attack Lab & Simulations view (`/attack-lab`).
- `docs/evidence/screenshots/03-security-ledger.png` — Live Persisted Security Ledger view (`/security-ledger`).
- `docs/evidence/screenshots/04-forensics-timeline.png` — Live Forensics & Incident Timeline view (`/forensics`).
