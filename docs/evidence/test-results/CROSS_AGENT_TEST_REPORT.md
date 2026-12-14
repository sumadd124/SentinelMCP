# SentinelMCP Agensi Skill — Cross-Agent Testing Report (M7)

> **Test Date:** 2026-12-14
> **Package Tested:** `sentinelmcp-skill.zip` (`SKILL.md` + `config/` + `scripts/` + `references/`)

---

## 1. Tested Agent Profiles

Compatibility is claimed **only** for the profiles actually executed below:

| Profile | Agent Type & Model | Scope Tested | Outcome |
| :--- | :--- | :--- | :--- |
| **Profile A** | Read-Only Research Subagent (`research`, Gemini Flash) | Cold-read comprehension of `SKILL.md`, `config/config.example`, and `references/*` + cross-check against `src/` | **PASS (with 4 refinements applied)** |
| **Profile B** | Autonomous Tool-Using Subagent (`self`, Gemini Flash) | Isolated extraction of `sentinelmcp-skill.zip` into `%TEMP%`, zero-dependency execution of `scripts/scanner.mjs` across 4 positive/negative CLI test cases, and cleanup | **PASS (4/4 CLI cases matched expected exit codes)** |

---

## 2. Verified Test Matrix (Profile B — Isolated ZIP Execution)

| Case | Scenario | Command Executed | Expected Exit | Observed Exit | Result |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **2a** | Valid template config audit | `node scripts/scanner.mjs --mode config --config config/config.example --fail-on high --format text` | `0` | `0` (`PASS`, 1 MEDIUM placeholder finding) | **PASS** |
| **2b** | Invalid config (`CAPABILITY_SECRET=tooshort`, `BEDROCK_ENABLED=true`, empty `BEDROCK_GUARDRAIL_ID`) | `node scripts/scanner.mjs --mode config --config .env --format text` | `1` | `1` (`FAIL`, `CFG-CAP-SHORT` + `CFG-BEDROCK-ID`) | **PASS** |
| **2c** | Prompt injection payload inspection | `node scripts/scanner.mjs --mode payload --payload ... --format json` | `1` | `1` (`FAIL`, `GR-PROMPT-OVERRIDE` critical) | **PASS** |
| **2d** | Invalid CLI mode | `node scripts/scanner.mjs --mode nonexistent` | `2` | `2` (`[SCANNER_ERROR] Invalid --mode`) | **PASS** |

---

## 3. Issues Discovered During M7 & Fixes Applied

1. **`DATABASE_PATH` not honored in `src/ledger/database.ts` (Profile A):**
   - *Fix:* Updated `src/ledger/database.ts` to resolve `process.env.DATABASE_PATH` when set (falling back to `data/sentinel_ledger.db`) and auto-create parent directories.
2. **Port Default Clarity (`3000` vs `3001`) (Profile A):**
   - *Fix:* Clarified in `SKILL.md` that `.env.example` starts with `PORT=3000` while `node dist/cli.js http` defaults to `3001` if `PORT` is unset.
3. **Complete Tool Argument Schemas & Scanner Path Clarity (Profile A):**
   - *Fix:* Added exact required/optional parameter schemas for all 6 built-in tools in `SKILL.md` and changed Example 4 from `--config .env.example` to `--config config/config.example`.
4. **Windows PowerShell Inline JSON Quoting (Profile B):**
   - *Fix:* Updated `SKILL.md` Section 4 to explicitly note that `--payload` accepts a `.json` file path (recommended on Windows PowerShell to avoid quote stripping).
5. **ZIP Re-Packaged & Verified:** Rebuilt `sentinelmcp-skill.zip` after applying all M7 fixes and re-ran the full automated test suite.

---

## 4. Compatibility Limitations

- Untested on third-party external agent platforms (e.g., Claude Desktop, Cursor, Codex CLI) outside this session's two verified subagent profiles.
- On Windows PowerShell, passing inline JSON strings to `node scripts/scanner.mjs --payload` requires either a `.json` file path or `--%` stop-parsing syntax.
- Live `--mode probe` requires a reachable SentinelMCP Gateway (`http:` or `https:`).
