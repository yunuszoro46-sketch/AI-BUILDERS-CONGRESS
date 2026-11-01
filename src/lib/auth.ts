import { createHash, timingSafeEqual } from "node:crypto";

// Shared-PIN check for the verifier routes. This is a shared secret over plain HTTP in the
// preliminary: it keeps casual callers out and is NOT proof of who someone is.
// An unset or empty VERIFIER_PIN means nobody gets in.
export function pinOk(req: Request): boolean {
  const expected = process.env.VERIFIER_PIN;
  if (!expected) return false;
  const given = req.headers.get("x-verifier-pin");
  if (!given) return false;
  // Hash both so the comparison is constant-time and length does not leak.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
