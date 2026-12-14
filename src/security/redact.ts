const SENSITIVE_KEY_PATTERN =
  /^(capability_token|_capabilitytoken|token|secret|password|authorization|apikey|api_key|authtoken|auth_token)$/i;

const REDACTED_VALUE = "[REDACTED]";

/**
 * Recursively clones an object/array and masks sensitive credential or
 * capability token fields before persistence or telemetry broadcast.
 */
export function redactSensitivePayload<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitivePayload(item)) as unknown as T;
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = REDACTED_VALUE;
      } else {
        out[key] = redactSensitivePayload(val);
      }
    }
    return out as T;
  }

  return value;
}
