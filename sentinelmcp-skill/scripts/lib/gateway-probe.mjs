const RAW_TOKEN_PATTERN = /"capability_token"\s*:\s*"(?!\[REDACTED\])[^"]+\.[^"]+"/;

/**
 * Safely probes a live SentinelMCP Gateway using read-only endpoints:
 * GET /health, GET /, GET /api/audit/events, GET /api/transactions.
 */
export async function probeGateway(rawBaseUrl, timeoutMs = 5000) {
  let parsedUrl;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new Error(`Invalid gateway URL: ${rawBaseUrl}`);
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error(`Unsupported protocol '${parsedUrl.protocol}'. Only http: and https: are allowed.`);
  }

  const baseUrl = parsedUrl.toString().replace(/\/+$/, "");
  const findings = [];
  const summary = {
    gatewayUrl: baseUrl,
    healthy: false,
    service: null,
    auditEventsCount: 0,
    blockedCount: 0,
    transactionsCount: 0,
    rolledBackCount: 0,
  };

  async function fetchJson(endpoint) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}${endpoint}`, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${endpoint}`);
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // 1. Health check
  try {
    const health = await fetchJson("/health");
    summary.healthy = health?.status === "ok" || health?.status === "HEALTHY";
    summary.service = health?.service || "unknown";
    if (!summary.healthy) {
      findings.push({
        id: "PROBE-UNHEALTHY",
        severity: "high",
        category: "availability",
        message: `Gateway /health returned unexpected status: ${String(health?.status)}`,
        remediation: "Check gateway logs and database connectivity.",
      });
    }
  } catch (err) {
    findings.push({
      id: "PROBE-UNREACHABLE",
      severity: "high",
      category: "availability",
      message: `Unable to reach SentinelMCP Gateway at ${baseUrl}/health: ${err instanceof Error ? err.message : String(err)}`,
      remediation: "Ensure the SentinelMCP gateway is running (`node dist/cli.js http`) and reachable.",
    });
    return { summary, findings };
  }

  // 2. Audit events summary
  try {
    const audit = await fetchJson("/api/audit/events");
    const events = Array.isArray(audit?.events) ? audit.events : [];
    summary.auditEventsCount = events.length;
    summary.blockedCount = events.filter((e) => e?.verdict === "BLOCKED").length;
  } catch (err) {
    findings.push({
      id: "PROBE-AUDIT-ERR",
      severity: "medium",
      category: "telemetry",
      message: `Failed to query /api/audit/events: ${err instanceof Error ? err.message : String(err)}`,
      remediation: "Verify SQLite/Turso database migrations ran cleanly.",
    });
  }

  // 3. Transactions & redaction verification
  try {
    const txData = await fetchJson("/api/transactions");
    const txs = Array.isArray(txData?.transactions) ? txData.transactions : [];
    const steps = Array.isArray(txData?.steps) ? txData.steps : [];
    summary.transactionsCount = txs.length;
    summary.rolledBackCount = txs.filter((t) => t?.status === "ROLLED_BACK").length;

    const unredactedSteps = steps.filter(
      (s) => typeof s?.input_payload === "string" && RAW_TOKEN_PATTERN.test(s.input_payload)
    );
    if (unredactedSteps.length > 0) {
      findings.push({
        id: "PROBE-UNREDACTED-LEDGER",
        severity: "medium",
        category: "data-redaction",
        message: `Detected ${unredactedSteps.length} historical transaction step(s) with unredacted capability_token values in /api/transactions.`,
        remediation: "Ensure M2 redaction is deployed and purge or redact legacy rows in transaction_steps.",
      });
    }
  } catch (err) {
    findings.push({
      id: "PROBE-TX-ERR",
      severity: "medium",
      category: "ledger",
      message: `Failed to query /api/transactions: ${err instanceof Error ? err.message : String(err)}`,
      remediation: "Verify database connectivity and table schema.",
    });
  }

  return { summary, findings };
}
