# SentinelMCP — Dependency & Advisory Audit Report (M2)

> **Audit Date:** 2026-12-14
> **Lockfile Inspected:** `package-lock.json`

---

## 1. Locked Core Package Versions

| Package | Locked Version | Role |
| :--- | :--- | :--- |
| `fastify` | `5.12.7` | HTTP & SSE Gateway |
| `@modelcontextprotocol/sdk` | `1.32.1` | Official MCP Protocol SDK |
| `@libsql/client` | `0.14.0` | SQLite / Turso Ledger Client |
| `zod` | `3.25.76` | Schema & Config Validation |
| `vitest` | `3.2.7` | Automated Test Runner |
| `next` (`packages/dashboard`) | `16.4.2` | Dashboard Web Application |
| `react` / `react-dom` | `19.3.0` | Dashboard UI Runtime |

---

## 2. Known Advisories & Network Constraint

1. **Online `npm audit` Status:** In this execution environment, outbound connections from `npm` to `registry.npmjs.org` time out, preventing live `npm audit` resolution and online package upgrades during this session.
2. **Next.js (`16.4.2`) Advisory:** Confirmed during `npm run build:dashboard`, where Next.js CLI printed:
   > `Your version of Next.js is affected by a known security vulnerability. We strongly recommend you upgrade Next.js.`
   - **Recommended Safe Remediation (when online):**
     ```powershell
     cd packages/dashboard
     npx next upgrade --agent=security
     # or: npm install next@latest eslint-config-next@latest --workspace=dashboard
     ```
3. **Zod (`3.25.76`) Advisory:** Historical status reported a Zod advisory. Keeping Zod on the `3.x` minor/patch line avoids breaking `@modelcontextprotocol/sdk` peer compatibility (`zod ^3.24.2`).
   - **Recommended Safe Remediation (when online):**
     ```powershell
     npm audit
     npm update zod
     npm test && npm run build
     ```
4. **Vitest / Windows Application Control:** Verified that `vitest@3.2.7` runs natively on this Windows host without Rolldown native binding blocks. Added `vitest.config.ts` (`fileParallelism: false`, `testTimeout: 20000`) to eliminate SQLite/Turso parallel lock contention.
