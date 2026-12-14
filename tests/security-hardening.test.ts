import { describe, it, expect, beforeAll } from "vitest";
import crypto from "node:crypto";
import { config } from "../src/config.js";
import { issueCapabilityToken, verifyCapabilityToken } from "../src/security/capability.js";
import { PolicyEnforcer } from "../src/security/policy.js";
import { redactSensitivePayload } from "../src/security/redact.js";
import { TransactionLedger } from "../src/ledger/transactions.js";
import { db, runMigrations } from "../src/ledger/database.js";
import { broadcaster } from "../src/telemetry/events.js";
import { buildApp } from "../src/index.js";

describe("M2 Security Hardening & Fail-Closed Regression Suite", () => {
  beforeAll(async () => {
    await runMigrations();
  });

  it("rejects malformed capability tokens fail-closed (missing dot, extra dots, bad signature, invalid claims)", async () => {
    expect((await verifyCapabilityToken("", "execute_transfer")).valid).toBe(false);
    expect((await verifyCapabilityToken("nodothere", "execute_transfer")).valid).toBe(false);
    expect((await verifyCapabilityToken("a.b.c", "execute_transfer")).valid).toBe(false);
    expect((await verifyCapabilityToken(".sigonly", "execute_transfer")).valid).toBe(false);
    expect((await verifyCapabilityToken("payloadonly.", "execute_transfer")).valid).toBe(false);

    // Valid HMAC over malformed claims payload (missing required fields)
    const badPayload = Buffer.from(JSON.stringify({ action: "execute_transfer" })).toString("base64url");
    const validSig = crypto
      .createHmac("sha256", config.CAPABILITY_SECRET)
      .update(badPayload)
      .digest("base64url");
    const res = await verifyCapabilityToken(`${badPayload}.${validSig}`, "execute_transfer");
    expect(res.valid).toBe(false);
    expect(res.error).toContain("Malformed capability token claims payload");
  });

  it("enforces token maxAmount ceiling and rejects non-finite/negative requestedAmount", async () => {
    const token = issueCapabilityToken({
      action: "execute_transfer",
      scope: "accounts:ACC_1001:*",
      expiresInSeconds: 300,
      maxAmount: 100,
    });

    const overLimit = await verifyCapabilityToken(token, "execute_transfer", 250);
    expect(overLimit.valid).toBe(false);
    expect(overLimit.error).toContain("Token amount limit exceeded");

    const negativeAmount = await verifyCapabilityToken(token, "execute_transfer", -5);
    expect(negativeAmount.valid).toBe(false);
    expect(negativeAmount.error).toContain("Invalid requested amount");
  });

  it("enforces policy maxTransferThreshold and rejects malformed non-object params", async () => {
    const overThreshold = await PolicyEnforcer.evaluate(
      "execute_transfer",
      { requiresCapabilityToken: true, maxTransferThreshold: 10000 },
      { amount: 25000, capability_token: "ignored" },
      "tx-threshold-test"
    );
    expect(overThreshold.authorized).toBe(false);
    expect(overThreshold.reason).toContain("maxTransferThreshold");

    const malformed = await PolicyEnforcer.evaluate(
      "read_invoice",
      { requiresCapabilityToken: false },
      null as unknown as Record<string, unknown>,
      "tx-malformed-test"
    );
    expect(malformed.authorized).toBe(false);
    expect(malformed.reason).toContain("Malformed payload");
  });

  it("redacts capability_token and secrets before ledger persistence and SSE broadcast", async () => {
    const rawSecretToken = "eyJhY3Rpb24iOiJ0ZXN0In0.supersecret-signature-value";
    const redacted = redactSensitivePayload({
      source_account: "ACC_1001",
      amount: 50,
      capability_token: rawSecretToken,
      nested: { api_key: "sk-12345" },
    });
    expect(redacted.capability_token).toBe("[REDACTED]");
    expect(redacted.nested.api_key).toBe("[REDACTED]");
    expect(redacted.source_account).toBe("ACC_1001");

    // Verify ledger persistence redacts capability_token
    const txId = await TransactionLedger.createTransaction("redaction-test");
    await TransactionLedger.recordStepSuccess(
      txId,
      "execute_transfer",
      { source_account: "ACC_1001", destination_account: "ACC_2002", amount: 10, capability_token: rawSecretToken },
      { status: "SUCCESS" }
    );
    const stepRow = await db.execute({
      sql: "SELECT input_payload FROM transaction_steps WHERE transaction_id = ?",
      args: [txId],
    });
    const stored = String(stepRow.rows[0]?.input_payload ?? "");
    expect(stored).not.toContain(rawSecretToken);
    expect(stored).toContain("[REDACTED]");

    // Verify SSE broadcaster redacts params
    let captured: Record<string, unknown> | null = null;
    const listener = (evt: Record<string, unknown>) => {
      captured = evt;
    };
    broadcaster.on("telemetry", listener);
    broadcaster.broadcast({
      type: "TOOL_REQUEST",
      toolName: "execute_transfer",
      params: { amount: 10, capability_token: rawSecretToken },
    });
    broadcaster.off("telemetry", listener);

    expect(captured).not.toBeNull();
    expect(JSON.stringify(captured)).not.toContain(rawSecretToken);
    expect(JSON.stringify(captured)).toContain("[REDACTED]");
  });

  it("validates tool payloads against Zod schemas on POST /api/tools/execute", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/tools/execute",
      payload: {
        toolName: "send_email",
        args: { to: "not-an-email", subject: "Hi", body: "Hello" },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.authorized).toBe(false);
    expect(body.verdict).toBe("BLOCKED");
    expect(body.reason).toContain("Malformed tool payload");
    await app.close();
  });
});
