import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, resetLoginBackoff } from "@/lib/access";
import { closeDb, getDb } from "@/lib/db";
import { DELETE, GET, POST, PUT } from "./session/route";

// S1: POST /api/session logs in, GET says who is signed in, DELETE logs out. Cookie HttpOnly + SameSite=Strict; Origin
// must be on the allow-list for POST and DELETE (CSRF); a wrong password is 401 and repeated failures back off (429).

const PW = "correct horse battery";
const ORIGIN = "http://localhost:3000";
const post = (body: unknown, headers: Record<string, string> = { origin: ORIGIN }) =>
  POST(new Request(`${ORIGIN}/api/session`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0];

beforeEach(() => {
  closeDb();
  resetLoginBackoff();
  createUser(getDb(), { username: "coord.amina", password: PW, role: "coordinator", organisation: "Riverside Emergency Coordination (simulated)", team: null });
});
afterEach(() => { closeDb(); vi.unstubAllEnvs(); });

describe("/api/session", () => {
  it("login sets an HttpOnly SameSite=Strict cookie and answers who signed in, never the token or hash", async () => {
    const res = await post({ username: "coord.amina", password: PW });
    expect(res.status).toBe(200);
    const sc = res.headers.get("set-cookie") ?? "";
    expect(sc).toMatch(/^qs_session=[A-Za-z0-9_-]{43};/);
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=Strict/i);
    expect(sc).toMatch(/Path=\//);
    expect(sc).not.toMatch(/Secure/); // plain http on localhost
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ actor: { kind: "coordinator", username: "coord.amina", organisation: "Riverside Emergency Coordination (simulated)", team: null } });
    expect(text).not.toMatch(/token|hash|password/i);
  });

  it("over https the cookie is Secure (when that origin is allowed)", async () => {
    const send = () => POST(new Request("https://qs.example/api/session", { method: "POST", headers: { origin: "https://qs.example", "content-type": "application/json" }, body: JSON.stringify({ username: "coord.amina", password: PW }) }));
    expect((await send()).status).toBe(403); // not on the default allow-list
    vi.stubEnv("ALLOWED_ORIGINS", "https://qs.example");
    const res = await send();
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/; Secure/);
  });

  it("GET with the cookie answers the actor; without it 401", async () => {
    const cookie = cookieOf(await post({ username: "coord.amina", password: PW }));
    const me = await GET(new Request(`${ORIGIN}/api/session`, { headers: { cookie } }));
    expect(me.status).toBe(200);
    expect((await me.json()).actor.username).toBe("coord.amina");
    expect((await GET(new Request(`${ORIGIN}/api/session`))).status).toBe(401);
  });

  it("wrong password 401; five failures then 429 with Retry-After", async () => {
    expect((await post({ username: "coord.amina", password: "wrong password!!" })).status).toBe(401);
    for (let i = 0; i < 4; i++) await post({ username: "coord.amina", password: "wrong password!!" });
    const res = await post({ username: "coord.amina", password: PW });
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("CSRF: POST and DELETE without an allowed Origin are 403 and do nothing", async () => {
    const bad = await post({ username: "coord.amina", password: PW }, { origin: "http://evil.example" });
    expect(bad.status).toBe(403);
    expect(bad.headers.get("set-cookie")).toBeNull();
    expect((await post({ username: "coord.amina", password: PW }, {})).status).toBe(403);
    const cookie = cookieOf(await post({ username: "coord.amina", password: PW }));
    const del = await DELETE(new Request(`${ORIGIN}/api/session`, { method: "DELETE", headers: { cookie, origin: "http://evil.example" } }));
    expect(del.status).toBe(403);
    expect((await GET(new Request(`${ORIGIN}/api/session`, { headers: { cookie } }))).status).toBe(200);
  });

  it("logout ends the session and clears the cookie", async () => {
    const cookie = cookieOf(await post({ username: "coord.amina", password: PW }));
    const del = await DELETE(new Request(`${ORIGIN}/api/session`, { method: "DELETE", headers: { cookie, origin: ORIGIN } }));
    expect(del.status).toBe(200);
    expect(del.headers.get("set-cookie")).toMatch(/qs_session=;.*Max-Age=0/i);
    expect((await GET(new Request(`${ORIGIN}/api/session`, { headers: { cookie } }))).status).toBe(401);
  });

  it("bad bodies are 400; other methods 405", async () => {
    expect((await post({ username: "coord.amina" })).status).toBe(400);
    expect((await post("nope")).status).toBe(400);
    expect((await PUT()).status).toBe(405);
  });
});
