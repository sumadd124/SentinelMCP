import fs from "node:fs";
import path from "node:path";

const PLACEHOLDER_SECRETS = new Set([
  "sentinel-local-dev-secret-32-chars-min",
  "replace_with_64_character_hex_secret_generated_via_crypto",
  "changeme",
  "secret",
]);

const LEAK_PATTERNS = [
  { id: "SECRET-PEM", label: "Private key material detected", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: "SECRET-AWS", label: "Possible AWS access key detected", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "SECRET-JWT", label: "Possible bearer/JWT token detected", regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
];

/**
 * Parses KEY=VALUE lines from a dotenv-style file without exposing raw values.
 */
export function parseEnvContent(raw) {
  const map = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

/**
 * Extracts environment key-value maps from either a JSON MCP config or dotenv file.
 */
function extractConfigEnv(raw, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".json") {
    const parsed = JSON.parse(raw);
    const merged = {};
    if (parsed && typeof parsed === "object") {
      if (parsed.env && typeof parsed.env === "object") {
        Object.assign(merged, parsed.env);
      }
      if (parsed.mcpServers && typeof parsed.mcpServers === "object") {
        for (const srv of Object.values(parsed.mcpServers)) {
          if (srv && typeof srv === "object" && srv.env && typeof srv.env === "object") {
            Object.assign(merged, srv.env);
          }
        }
      }
    }
    return merged;
  }
  return parseEnvContent(raw);
}

/**
 * Audits a SentinelMCP env/JSON configuration file for security posture issues.
 * Never returns raw secret values in findings.
 */
export function auditConfigFile(filePath) {
  const findings = [];
  if (!filePath || typeof filePath !== "string") {
    throw new Error("Config file path must be a non-empty string.");
  }

  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Configuration file not found: ${resolved}`);
  }

  const raw = fs.readFileSync(resolved, "utf8");
  const env = extractConfigEnv(raw, resolved);

  // 1. Secret leak scan
  for (const rule of LEAK_PATTERNS) {
    if (rule.regex.test(raw)) {
      findings.push({
        id: rule.id,
        severity: "critical",
        category: "secret-hygiene",
        message: `${rule.label} in ${path.basename(resolved)}.`,
        remediation: "Remove real credentials from config files and inject them via secure environment variables.",
      });
    }
  }

  // 2. CAPABILITY_SECRET check
  const capSecret = env.CAPABILITY_SECRET;
  if (!capSecret) {
    findings.push({
      id: "CFG-CAP-MISSING",
      severity: "high",
      category: "capability-auth",
      message: "CAPABILITY_SECRET is missing.",
      remediation: "Generate a >= 32-character random secret (e.g., `node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"`).",
    });
  } else if (capSecret.length < 32) {
    findings.push({
      id: "CFG-CAP-SHORT",
      severity: "high",
      category: "capability-auth",
      message: `CAPABILITY_SECRET is too short (${capSecret.length} chars; minimum 32 required).`,
      remediation: "Use at least 32 characters (64 hex chars recommended) for HMAC-SHA256 signing.",
    });
  } else if (PLACEHOLDER_SECRETS.has(capSecret) || /replace_with|your_secret|example/i.test(capSecret)) {
    findings.push({
      id: "CFG-CAP-PLACEHOLDER",
      severity: "medium",
      category: "capability-auth",
      message: "CAPABILITY_SECRET appears to be a default or placeholder value.",
      remediation: "Replace the placeholder with a unique cryptographically random secret before deployment.",
    });
  }

  // 3. AWS Bedrock Guardrails consistency
  if (String(env.BEDROCK_ENABLED).toLowerCase() === "true" && !env.BEDROCK_GUARDRAIL_ID) {
    findings.push({
      id: "CFG-BEDROCK-ID",
      severity: "high",
      category: "guardrail",
      message: "BEDROCK_ENABLED=true but BEDROCK_GUARDRAIL_ID is empty (gateway will fail closed on every inspected tool).",
      remediation: "Set BEDROCK_GUARDRAIL_ID or set BEDROCK_ENABLED=false for local deterministic guardrails.",
    });
  }

  // 4. Turso database auth consistency
  if (env.TURSO_DATABASE_URL && !env.TURSO_AUTH_TOKEN) {
    findings.push({
      id: "CFG-TURSO-TOKEN",
      severity: "high",
      category: "database",
      message: "TURSO_DATABASE_URL is configured without TURSO_AUTH_TOKEN.",
      remediation: "Provide TURSO_AUTH_TOKEN or unset TURSO_DATABASE_URL to use local SQLite.",
    });
  }

  // 5. Public bind + CORS awareness
  if (env.HOST === "0.0.0.0" && !env.ALLOWED_ORIGINS) {
    findings.push({
      id: "CFG-HOST-PUBLIC",
      severity: "low",
      category: "network",
      message: "HOST is bound to 0.0.0.0 without explicit ALLOWED_ORIGINS configured.",
      remediation: "Bind to 127.0.0.1 for local use, or set ALLOWED_ORIGINS and place /api/tokens/issue behind authentication.",
    });
  }

  return {
    target: path.basename(resolved),
    checkedKeys: Object.keys(env).sort(),
    findings,
  };
}
