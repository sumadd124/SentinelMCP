#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { auditConfigFile } from "./lib/config-audit.mjs";
import { inspectToolPayload } from "./lib/payload-inspector.mjs";
import { probeGateway } from "./lib/gateway-probe.mjs";

const SEVERITY_RANK = { low: 1, medium: 2, high: 3, critical: 4 };
const VALID_MODES = new Set(["config", "payload", "probe", "all"]);
const VALID_FORMATS = new Set(["text", "json"]);

export function printHelp() {
  console.log(`SentinelMCP Security Scanner (Zero-Dependency Node.js CLI)

Usage:
  node scripts/scanner.mjs --mode <config|payload|probe|all> [options]

Options:
  --mode <mode>          Scan mode: config, payload, probe, or all (required)
  --config <path>        Path to .env, .env.example, or MCP JSON config file
  --payload <json|path>  JSON string or path to JSON file with { toolName, args }
  --gateway-url <url>    Live SentinelMCP Gateway base URL (e.g. http://127.0.0.1:3001)
  --format <text|json>   Output format (default: text)
  --fail-on <severity>   Minimum severity for exit code 1: low|medium|high|critical (default: high)
  --help                 Show this help message

Exit Codes:
  0  Passed (no findings >= --fail-on threshold)
  1  Security findings detected >= --fail-on threshold
  2  Invalid CLI usage, missing file, or malformed input
`);
}

export function parseArgs(argv) {
  const opts = {
    mode: "",
    config: "",
    payload: "",
    gatewayUrl: "",
    format: "text",
    failOn: "high",
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--mode") {
      opts.mode = argv[++i] || "";
    } else if (arg === "--config") {
      opts.config = argv[++i] || "";
    } else if (arg === "--payload") {
      opts.payload = argv[++i] || "";
    } else if (arg === "--gateway-url") {
      opts.gatewayUrl = argv[++i] || "";
    } else if (arg === "--format") {
      opts.format = argv[++i] || "";
    } else if (arg === "--fail-on") {
      opts.failOn = (argv[++i] || "").toLowerCase();
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function loadPayloadInput(rawInput) {
  const trimmed = rawInput.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return JSON.parse(trimmed);
  }
  const resolved = path.resolve(trimmed);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Payload file not found: ${resolved}`);
  }
  return JSON.parse(fs.readFileSync(resolved, "utf8"));
}

export async function runScanner(opts) {
  if (!VALID_MODES.has(opts.mode)) {
    throw new Error(`Invalid --mode '${opts.mode}'. Expected one of: config, payload, probe, all.`);
  }
  if (!VALID_FORMATS.has(opts.format)) {
    throw new Error(`Invalid --format '${opts.format}'. Expected 'text' or 'json'.`);
  }
  if (!SEVERITY_RANK[opts.failOn]) {
    throw new Error(`Invalid --fail-on '${opts.failOn}'. Expected low, medium, high, or critical.`);
  }

  const report = {
    scanner: "sentinelmcp-security-scanner",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    mode: opts.mode,
    failOn: opts.failOn,
    results: {},
    findings: [],
  };

  const runConfig = opts.mode === "config" || (opts.mode === "all" && Boolean(opts.config));
  const runPayload = opts.mode === "payload" || (opts.mode === "all" && Boolean(opts.payload));
  const runProbe = opts.mode === "probe" || (opts.mode === "all" && Boolean(opts.gatewayUrl));

  if (opts.mode === "config" && !opts.config) {
    throw new Error("--config <path> is required when --mode config is selected.");
  }
  if (opts.mode === "payload" && !opts.payload) {
    throw new Error("--payload <json|path> is required when --mode payload is selected.");
  }
  if (opts.mode === "probe" && !opts.gatewayUrl) {
    throw new Error("--gateway-url <url> is required when --mode probe is selected.");
  }
  if (opts.mode === "all" && !runConfig && !runPayload && !runProbe) {
    throw new Error("--mode all requires at least one of --config, --payload, or --gateway-url.");
  }

  if (runConfig) {
    const res = auditConfigFile(opts.config);
    report.results.config = res;
    report.findings.push(...res.findings);
  }

  if (runPayload) {
    const parsedPayload = loadPayloadInput(opts.payload);
    const res = inspectToolPayload(parsedPayload);
    report.results.payload = res;
    report.findings.push(...res.findings);
  }

  if (runProbe) {
    const res = await probeGateway(opts.gatewayUrl);
    report.results.probe = res;
    report.findings.push(...res.findings);
  }

  const threshold = SEVERITY_RANK[opts.failOn];
  const failingFindings = report.findings.filter(
    (f) => (SEVERITY_RANK[f.severity] || 0) >= threshold
  );

  report.summary = {
    totalFindings: report.findings.length,
    failingFindings: failingFindings.length,
    status: failingFindings.length > 0 ? "FAIL" : "PASS",
  };

  return {
    report,
    exitCode: failingFindings.length > 0 ? 1 : 0,
  };
}

function formatTextReport(report) {
  const lines = [
    `=== SentinelMCP Security Scanner v${report.version} ===`,
    `Mode: ${report.mode} | Threshold: ${report.failOn.toUpperCase()} | Status: ${report.summary.status}`,
    `Total Findings: ${report.summary.totalFindings} (Failing: ${report.summary.failingFindings})`,
  ];

  if (report.results.probe?.summary) {
    const p = report.results.probe.summary;
    lines.push(
      `Gateway Probe: ${p.gatewayUrl} | Healthy: ${p.healthy} | Audit Events: ${p.auditEventsCount} (Blocked: ${p.blockedCount}) | Transactions: ${p.transactionsCount} (Rolled Back: ${p.rolledBackCount})`
    );
  }

  if (report.findings.length === 0) {
    lines.push("No security findings detected.");
  } else {
    lines.push("");
    for (const f of report.findings) {
      lines.push(`[${f.severity.toUpperCase()}] ${f.id} (${f.category}): ${f.message}`);
      lines.push(`  Remediation: ${f.remediation}`);
    }
  }

  return lines.join("\n");
}

async function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || process.argv.length <= 2) {
      printHelp();
      process.exit(0);
    }

    const { report, exitCode } = await runScanner(opts);
    if (opts.format === "json") {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatTextReport(report));
    }
    process.exit(exitCode);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[SCANNER_ERROR] ${message}`);
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
