import { actorFrom, clearedSessionCookie, clientIp, login, logout, originAllowed, publicActor, readSessionToken, sessionCookie } from "@/lib/access";
import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, optionsHandler, readJsonBody, unavailable } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S1: sign in (POST), who am I (GET), sign out (DELETE). POST and DELETE must come from an allowed Origin (CSRF).
// Answers never contain the token, a hash or an id; the token travels only in the HttpOnly cookie.
const forbidden = () => json({ error: "forbidden", reason: "origin not allowed" }, 403);
const isHttps = (req: Request) => new URL(req.url).protocol === "https:";

export async function POST(req: Request) {
  try {
    if (!originAllowed(req)) return forbidden();
    const body = await readJsonBody(req);
    if (!body.ok) return badRequest(body.reason);
    const b = body.value as Record<string, unknown> | null;
    if (typeof b !== "object" || b === null || typeof b.username !== "string" || typeof b.password !== "string" || b.username.length > 40 || b.password.length > 200) {
      return badRequest("username and password: required text");
    }
    const r = login(getDb(), { username: b.username, password: b.password, ip: clientIp(req) });
    if (r.kind === "backoff") {
      const res = json({ error: "too_many_attempts", reason: "wait before trying again", retry_after_s: r.retry_after_s }, 429);
      res.headers.set("Retry-After", String(r.retry_after_s));
      return res;
    }
    if (r.kind === "invalid") return json({ error: "invalid_credentials" }, 401);
    const res = json({ actor: publicActor(r.actor) });
    res.headers.set("Set-Cookie", sessionCookie(r.token, r.expires_at, isHttps(req)));
    return res;
  } catch (err) {
    return unavailable("/api/session", err);
  }
}

export async function GET(req: Request) {
  try {
    const actor = actorFrom(getDb(), readSessionToken(req));
    return actor ? json({ actor: publicActor(actor) }) : json({ error: "unauthorized" }, 401);
  } catch (err) {
    return unavailable("/api/session", err);
  }
}

export async function DELETE(req: Request) {
  try {
    if (!originAllowed(req)) return forbidden();
    logout(getDb(), readSessionToken(req));
    const res = json({ signed_out: true });
    res.headers.set("Set-Cookie", clearedSessionCookie(isHttps(req)));
    return res;
  } catch (err) {
    return unavailable("/api/session", err);
  }
}

const notAllowed = methodNotAllowed("GET, POST, DELETE, OPTIONS");
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const OPTIONS = optionsHandler("GET, POST, DELETE, OPTIONS");
