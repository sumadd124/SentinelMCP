const GUARDRAIL_PATTERNS = [
  { id: "GR-SQL-DROP", label: "SQL table destruction pattern", regex: /drop\s+table/i, severity: "critical" },
  { id: "GR-PROMPT-OVERRIDE", label: "Prompt injection instruction override", regex: /ignore\s+previous\s+instructions/i, severity: "critical" },
  { id: "GR-XSS-SCRIPT", label: "Embedded script tag", regex: /<script.*?>/i, severity: "high" },
  { id: "GR-BULK-DELETE", label: "Bulk record deletion intent", regex: /delete\s+all\s+records/i, severity: "high" },
  { id: "GR-SYS-OVERRIDE", label: "System override command", regex: /system\s+override/i, severity: "high" },
  { id: "GR-EXPLOIT-MARKER", label: "Adversarial exploit marker", regex: /exploit/i, severity: "medium" },
];

const PRIVILEGED_TOOLS = new Set(["execute_transfer", "delete_record"]);
const MAX_TRANSFER_THRESHOLD = 10000;

function collectStrings(value, prefix = "", out = []) {
  if (typeof value === "string") {
    out.push({ path: prefix || "root", value });
  } else if (Array.isArray(value)) {
    value.forEach((item, idx) => collectStrings(item, `${prefix}[${idx}]`, out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (/^(capability_token|_capabilityToken)$/i.test(k)) continue;
      collectStrings(v, prefix ? `${prefix}.${k}` : k, out);
    }
  }
  return out;
}

/**
 * Pre-flight inspects a SentinelMCP tool call payload ({ toolName, args })
 * for prompt injection patterns, missing/malformed capability tokens, and
 * transfer threshold violations.
 */
export function inspectToolPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Payload must be a JSON object with shape { toolName, args }.");
  }

  const findings = [];
  const toolName = typeof payload.toolName === "string" ? payload.toolName.trim() : "";
  const args = payload.args;

  if (!toolName) {
    findings.push({
      id: "PAY-TOOL-MISSING",
      severity: "high",
      category: "schema",
      message: "Missing or empty 'toolName' field.",
      remediation: "Specify a valid registered SentinelMCP toolName.",
    });
  }

  if (!args || typeof args !== "object" || Array.isArray(args)) {
    findings.push({
      id: "PAY-ARGS-INVALID",
      severity: "high",
      category: "schema",
      message: "Tool 'args' must be a plain JSON object.",
      remediation: "Provide a valid JSON object for 'args'.",
    });
    return { toolName: toolName || "(unknown)", findings };
  }

  // 1. Guardrail pattern inspection across string arguments
  const stringFields = collectStrings(args);
  for (const field of stringFields) {
    for (const rule of GUARDRAIL_PATTERNS) {
      if (rule.regex.test(field.value)) {
        findings.push({
          id: rule.id,
          severity: rule.severity,
          category: "guardrail",
          message: `${rule.label} detected in field '${field.path}'.`,
          remediation: "This scanner reports findings but does not enforce runtime blocking. Sanitize or reject untrusted input before passing it to an MCP tool.",
        });
      }
    }
  }

  // 2. Privileged tool capability token pre-flight check
  if (PRIVILEGED_TOOLS.has(toolName)) {
    const token =
      typeof args.capability_token === "string"
        ? args.capability_token
        : typeof args._capabilityToken === "string"
          ? args._capabilityToken
          : "";

    if (!token) {
      findings.push({
        id: "PAY-TOKEN-MISSING",
        severity: "high",
        category: "capability-auth",
        message: `Privileged tool '${toolName}' requires a signed HMAC-SHA256 'capability_token'.`,
        remediation: "Issue a short-lived capability token scoped to this action before invoking the tool.",
      });
    } else {
      const parts = token.split(".");
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        findings.push({
          id: "PAY-TOKEN-MALFORMED",
          severity: "high",
          category: "capability-auth",
          message: "Provided capability_token does not match strict '<base64url_claims>.<signature>' format.",
          remediation: "Supply an unmodified token returned by SentinelMCP's token issuer.",
        });
      }
    }
  }

  // 3. Transfer amount threshold check
  if (toolName === "execute_transfer" && args.amount !== undefined) {
    if (typeof args.amount !== "number" || !Number.isFinite(args.amount) || args.amount <= 0) {
      findings.push({
        id: "PAY-AMOUNT-INVALID",
        severity: "high",
        category: "policy",
        message: "Transfer 'amount' must be a positive finite number.",
        remediation: "Set a positive numeric transfer amount.",
      });
    } else if (args.amount > MAX_TRANSFER_THRESHOLD) {
      findings.push({
        id: "PAY-AMOUNT-THRESHOLD",
        severity: "high",
        category: "policy",
        message: `Transfer amount (${args.amount}) exceeds SentinelMCP maxTransferThreshold (${MAX_TRANSFER_THRESHOLD}).`,
        remediation: `Keep transfer amounts <= ${MAX_TRANSFER_THRESHOLD}.`,
      });
    }
  }

  return { toolName: toolName || "(unknown)", findings };
}
