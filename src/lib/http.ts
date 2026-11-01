// Shared response helpers for /api/*. Every response is JSON and never cached.

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

// For a body that is already a JSON string and must be returned byte-for-byte (the receipt).
export function jsonText(text: string, status = 200): Response {
  return new Response(text, { status, headers: HEADERS });
}

export const unauthorized = () => json({ error: "unauthorized" }, 401);
export const notFound = () => json({ error: "not_found" }, 404);
export const badRequest = (reason: string, error = "invalid_request") => json({ error, reason }, 400);

// Storage failed (disk, lock, unwritable path). 503 and not 400, so a phone retries the same POST
// and does not mark the report malformed. Not 500: the contract is that the API never answers 500.
export function unavailable(): Response {
  return new Response(JSON.stringify({ error: "unavailable" }), {
    status: 503,
    headers: { ...HEADERS, "Retry-After": "1" },
  });
}

export const MAX_BODY_BYTES = 16 * 1024;

export async function readJsonBody(req: Request): Promise<{ ok: true; value: unknown } | { ok: false; reason: string }> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false, reason: "body: larger than 16 KB" };
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return { ok: false, reason: "body: larger than 16 KB" };
  if (text.trim() === "") return { ok: false, reason: "body: empty" };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: "body: not valid JSON" };
  }
}
