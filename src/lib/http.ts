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

// The only things ever logged about a fault: the route, the error's code or class name, and which kind of
// fault it was. Never the message, the stack, the request body, a PIN, coordinates, a note, SQL or a file path.
export function errorCode(err: unknown): string {
  try {
    if (typeof err === "object" && err !== null) {
      const code = (err as { code?: unknown }).code;
      if (typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code)) return code;
      const name = (err as { name?: unknown }).name;
      if (typeof name === "string" && /^[A-Za-z0-9_]{1,64}$/.test(name)) return name;
    }
  } catch {
    // an object whose properties throw: report it as unknown
  }
  return "UNKNOWN";
}

// R7. An outage is the environment failing: the database file, SQLite, the file system, the ward graph. A defect
// is our own mistake (TypeError, a thrown string, a plain Error). Both answer the same locked 503, so a phone
// retries either way, but they are logged and counted separately so a bug is not mistaken for an outage.
export type ErrorClass = "outage" | "defect";
// Only environmental SQLite results are outages (busy, locked, disk, file, corruption). SQLITE_ERROR (a missing
// table or column, bad syntax), SQLITE_CONSTRAINT*, SQLITE_MISUSE and SQLITE_RANGE mean our own code is wrong.
const OUTAGE_CODE = /^(QS_[A-Z0-9_]+|SQLITE_(BUSY|LOCKED|IOERR|FULL|CANTOPEN|READONLY|CORRUPT|NOTADB|PROTOCOL|NOMEM|INTERRUPT|NOLFS|AUTH)(_[A-Z0-9_]+)?|E[A-Z0-9]+)$/;

export function classifyError(err: unknown): ErrorClass {
  try {
    if (typeof err === "object" && err !== null) {
      const code = (err as { code?: unknown }).code;
      if (typeof code === "string" && OUTAGE_CODE.test(code)) return "outage";
    }
  } catch {
    // fall through: an error we cannot even read is a defect
  }
  return "defect";
}

const counts = { outage: 0, defect: 0 };
export const errorCounts = () => ({ ...counts });
export const resetErrorCounts = () => { counts.outage = 0; counts.defect = 0; };

// Storage failed (disk, lock, unwritable path) or the handler has a bug. 503 and not 400, so a phone retries
// the same POST and does not mark the report malformed. Not 500: the contract is that the API never answers 500.
export function unavailable(route: string, err: unknown): Response {
  const kind = classifyError(err);
  counts[kind]++;
  console.error(
    kind === "outage"
      ? `[quakeshield] ${route} 503 ${errorCode(err)}`
      : `[quakeshield] ${route} 503 DEFECT ${errorCode(err)} #${counts.defect}`,
  );
  return new Response(JSON.stringify({ error: "unavailable" }), {
    status: 503,
    headers: { ...HEADERS, "Retry-After": "1" },
  });
}

// A handler for a method the route does not support: 405 with Allow and no-store. It never opens
// the database or checks the PIN.
export function methodNotAllowed(allow: string): () => Response {
  return () =>
    new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...HEADERS, Allow: allow },
    });
}

// OPTIONS for a route that handles every method (the unsupported ones with a 405): without this,
// Next.js answers OPTIONS itself and lists every method as allowed.
export function optionsHandler(allow: string): () => Response {
  return () => new Response(null, { status: 204, headers: { Allow: allow, "Cache-Control": "no-store" } });
}

export const MAX_BODY_BYTES = 16 * 1024;
const TOO_LARGE = { ok: false, reason: "body: larger than 16 KB" } as const;

// Reads the request body as JSON, counting bytes as they arrive. Once more than MAX_BODY_BYTES
// has been seen the stream is cancelled and reading stops, with or without a Content-Length header.
export async function readJsonBody(req: Request): Promise<{ ok: true; value: unknown } | { ok: false; reason: string }> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return TOO_LARGE;
  if (!req.body) return { ok: false, reason: "body: empty" };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return TOO_LARGE;
    }
    chunks.push(value);
  }

  const text = new TextDecoder().decode(Buffer.concat(chunks));
  if (text.trim() === "") return { ok: false, reason: "body: empty" };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: "body: not valid JSON" };
  }
}
