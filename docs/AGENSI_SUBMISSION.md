# SentinelMCP — Agensi Skill Submission Packet (M8)

> **Submission Artifact:** `sentinelmcp-skill.zip` (located at repository root `c:\Users\admin\sentinelmcp\sentinelmcp-skill.zip`)
> **Submission Mode:** Manual upload to Agensi (per Execution Rule 7 & M8 policy)

---

## 1. Skill Description (Ready for Agensi Listing)

**Name:** `sentinelmcp-security-gateway`
**Version:** `1.0.0`
**Summary:**
SentinelMCP is a zero-trust security gateway, capability-token policy enforcer, and Saga transaction monitor for AI agents using the Model Context Protocol (MCP). This Agensi Skill enables AI agents to connect to SentinelMCP over HTTP/SSE or MCP Stdio, enforce single-use HMAC-SHA256 capability tokens and dual-tier prompt injection guardrails, verify Saga rollback recovery, and run a bundled zero-dependency Node.js security scanner to audit configurations, pre-screen tool payloads, and probe live gateway posture.

---

## 2. Concise Technical Overview

- **Runtime Stack:** Node.js (v20+), TypeScript, Fastify 5, `@modelcontextprotocol/sdk`, Zod, `@libsql/client` (SQLite WAL / Turso), and Next.js 16 dashboard.
- **Zero-Trust Enforcement Pipeline:** Every tool invocation is assigned a tracked Saga transaction (`tx_*`), evaluated by `PolicyEnforcer` (guardrails + capability token verification + transfer thresholds), validated against Zod tool schemas, and logged to `audit_events`.
- **Bundled Security Scanner (`scripts/scanner.mjs`):** Pure Node.js ESM CLI (zero npm dependencies) providing static configuration hygiene auditing (`--mode config`), pre-flight payload & injection inspection (`--mode payload`), and read-only live gateway posture probing (`--mode probe`).

---

## 3. Installation Instructions

1. Extract `sentinelmcp-skill.zip` into your Agensi Skills directory (`SKILL.md` is at the archive root).
2. Run the bundled scanner immediately with Node.js v20+ (no `npm install` needed):
   ```bash
   node scripts/scanner.mjs --mode config --config config/config.example --format text
   ```
3. To run the SentinelMCP Gateway server alongside the Skill:
   ```bash
   git clone https://github.com/sumadd124/SentinelMCP.git
   cd SentinelMCP
   npm install
   cp .env.example .env
   # Set CAPABILITY_SECRET (>= 32 chars) and PORT=3001 in .env
   npm run build:gateway
   node dist/cli.js http   # or: node dist/cli.js stdio
   ```

---

## 4. Supported Capabilities (100% Verified)

- HMAC-SHA256 capability token issuance & constant-time (`crypto.timingSafeEqual`) verification.
- Strict fail-closed token format & Zod claims validation, TTL enforcement, exact action binding, and `maxAmount` ceiling checks.
- Single-use UUIDv4 nonce persistence in SQLite/Turso for replay attack prevention.
- Dual-tier prompt & content guardrails (deterministic local regex rules + fail-closed AWS Bedrock Guardrails).
- Policy `maxTransferThreshold` enforcement and Zod payload validation on HTTP and Stdio transports.
- Automatic reverse-order Saga transaction rollback and compensation (`execute_transfer`, `create_user_record`, `delete_record`).
- Sensitive payload redaction (`capability_token`, secrets) in ledger persistence, SSE telemetry, and Forensics UI.
- Zero-dependency Node.js Security Scanner CLI (`config`, `payload`, `probe`, `all`).

---

## 5. Known Limitations

- **`POST /api/tokens/issue`** has no built-in authentication and must be placed behind an external auth layer before any public network exposure.
- **`claims.scope`** is signed and audited, but resource-level wildcard matching is not currently enforced during token verification.
- **Built-in sandbox tools** (`read_invoice`, `send_email`, `mock_accounts`) are simulated demo targets.
- **Multi-step Saga rollbacks** across separate steps execute inside server-side orchestrations (such as Attack Lab `SAGA_ROLLBACK`); individual `/api/tools/execute` and Stdio calls auto-complete per invocation.
- **Pending Online Dependency Upgrades:** `next` (`16.4.2`) and `zod` (`3.25.76`) have known advisories documented in `docs/evidence/logs/dependency-audit-m2.md`; upgrade when connected to `registry.npmjs.org`.

---

## 6. Final Manual Submission Checklist

- [x] `sentinelmcp-skill.zip` created and verified cleanly.
- [x] `SKILL.md` is at the root of `sentinelmcp-skill.zip`.
- [x] `config/config.example`, `scripts/scanner.mjs` (+ `scripts/lib/*`), and `references/*` are all included and verified.
- [x] Secret scan passed (`0` real secrets, API keys, `.env` files, or private tokens).
- [x] Automated test suite passed (`7/7` test files, `18/18` tests) and full production build passed.
- [x] Cross-agent testing completed and documented in `docs/evidence/test-results/CROSS_AGENT_TEST_REPORT.md`.
- [ ] **Manual User Action:** Review changes, authorize `git commit` / `git push` if desired, and upload `sentinelmcp-skill.zip` to Agensi.
