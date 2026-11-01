import { createHash, timingSafeEqual } from "node:crypto";

const PLACEHOLDER_PIN = "change-me"; // what .env.example ships
const MIN_PIN_LENGTH = 8;

// A PIN that is unset, empty, the shipped placeholder, or too short counts as not configured.
function configuredPin(): string | null {
  const pin = process.env.VERIFIER_PIN;
  if (!pin || pin === PLACEHOLDER_PIN || pin.length < MIN_PIN_LENGTH) return null;
  return pin;
}

// Shared-PIN check for the verifier routes. This is a shared secret over plain HTTP in the
// preliminary: it keeps casual callers out and is NOT proof of who someone is.
// With no usable VERIFIER_PIN configured, nobody gets in.
export function pinOk(req: Request): boolean {
  const expected = configuredPin();
  if (!expected) return false;
  const given = req.headers.get("x-verifier-pin");
  if (!given) return false;
  // Hash both so the comparison is constant-time and length does not leak.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
