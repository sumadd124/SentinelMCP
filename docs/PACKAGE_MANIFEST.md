# SentinelMCP Agensi Skill — Package Manifest

> **Archive:** `sentinelmcp-skill.zip`
> **Generated:** 2026-12-14
> **Root Entrypoint:** `SKILL.md`
> **Secret Scan Result:** CLEAN (`0` credential/token leaks)
> **Link Verification:** `100%` of relative links in `SKILL.md` verified present

---

## Archive Contents (10 Files)

| Archive Path | Size (Bytes) | SHA-256 (Prefix) | Role |
| :--- | :---: | :---: | :--- |
| `SKILL.md` | 10,557 | `4b89e95923e55e2b` | Root Agensi Skill specification & agent instructions |
| `config/config.example` | 1,969 | `611e6f2b975081c1` | Secret-free `.env` and MCP client configuration template |
| `scripts/scanner.mjs` | 6,770 | `9d985fca97d46fff` | Zero-dependency Node.js Security Scanner CLI |
| `scripts/lib/config-audit.mjs` | 5,597 | `2ce1f8f4ebeeef82` | Static configuration & secret hygiene auditor |
| `scripts/lib/payload-inspector.mjs` | 5,089 | `a20bff9edc07768e` | Pre-flight prompt injection & capability payload inspector |
| `scripts/lib/gateway-probe.mjs` | 4,159 | `f86afb1a4c7e169c` | Read-only live SentinelMCP Gateway health & ledger probe |
| `references/ARCHITECTURE.md` | 2,358 | `d50d46c665f30e9d` | Gateway request pipeline, transports, and DB schema |
| `references/SECURITY_CAPABILITIES.md` | 2,539 | `5d82a1b3952b4f2b` | Security rules, token contract, and known limitations |
| `references/USAGE_GUIDE.md` | 2,169 | `9edde068f4427b4c` | Scanner CLI & HTTP API usage examples |
| `references/TROUBLESHOOTING.md` | 2,429 | `cb9136a61b78d9bd` | Error messages, scanner exit codes, and diagnostics |
