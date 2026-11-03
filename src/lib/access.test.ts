import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { actorFrom, CITIZEN, createUser, disableUser, hashPassword, login, logout, originAllowed, resetLoginBackoff, SESSION_HOURS, SYSTEM, verifyPassword } from "./access";
import { closeDb, getDb } from "./db";

// S1: accounts, sessions and the Actor every module write will take (SPEC §1, §4; ADR 0004). Server only.

const PW = "correct horse battery";
const t0 = new Date("2026-11-06T09:00:00Z");
const later = (ms: number) => new Date(t0.getTime() + ms);
const coord = () => createUser(getDb(), { username: "coord.amina", password: PW, role: "coordinator", organisation: "Riverside Emergency Coordination (simulated)", team: null });
const resp = () => createUser(getDb(), { username: "field.kestrel", password: PW, role: "field_responder", organisation: "Riverside Emergency Coordination (simulated)", team: "Rescue Unit Kestrel (simulated)" });

beforeEach(() => { closeDb(); resetLoginBackoff(); });
afterEach(() => closeDb());

describe("passwords", () => {
  it("scrypt hash with a salt: same password, different hashes; verify accepts only the right one", () => {
    const a = hashPassword(PW);
    const b = hashPassword(PW);
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword(PW, a)).toBe(true);
    expect(verifyPassword("wrong password!!", a)).toBe(false);
    expect(verifyPassword(PW, "garbage")).toBe(false);
  });
  it("a password shorter than 12 characters or a bad role is refused", () => {
    expect(() => createUser(getDb(), { username: "x.short", password: "short", role: "coordinator", organisation: "O (simulated)", team: null })).toThrow(/12/);
    expect(() => createUser(getDb(), { username: "x.role", password: PW, role: "admin" as never, organisation: "O (simulated)", team: null })).toThrow();
  });
  it("a field responder needs a team; a coordinator has none", () => {
    expect(() => createUser(getDb(), { username: "x.noteam", password: PW, role: "field_responder", organisation: "O (simulated)", team: null })).toThrow(/team/);
  });
});

describe("login and sessions", () => {
  it("right password: a session whose token resolves to the Actor; only the token's hash is stored", () => {
    coord();
    const r = login(getDb(), { username: "coord.amina", password: PW, ip: "1.1.1.1", now: t0 });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(r.expires_at).getTime() - t0.getTime()).toBe(SESSION_HOURS * 3_600_000);
    const stored = getDb().prepare("select token_hash from sessions").all() as { token_hash: string }[];
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(r.token);
    expect(actorFrom(getDb(), r.token, later(60_000))).toMatchObject({ kind: "coordinator", username: "coord.amina", organisation: "Riverside Emergency Coordination (simulated)" });
  });

  it("a field responder's Actor carries the team", () => {
    resp();
    const r = login(getDb(), { username: "field.kestrel", password: PW, ip: "1.1.1.1", now: t0 });
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(actorFrom(getDb(), r.token, t0)).toMatchObject({ kind: "field_responder", team: "Rescue Unit Kestrel (simulated)" });
  });

  it("wrong password and unknown user give the same answer", () => {
    coord();
    expect(login(getDb(), { username: "coord.amina", password: "wrong password!!", ip: "1.1.1.1", now: t0 })).toEqual({ kind: "invalid" });
    expect(login(getDb(), { username: "nobody.here", password: PW, ip: "1.1.1.1", now: t0 })).toEqual({ kind: "invalid" });
  });

  it("every login is a new token (no session fixation); logout ends only that session", () => {
    coord();
    const a = login(getDb(), { username: "coord.amina", password: PW, ip: "1.1.1.1", now: t0 });
    const b = login(getDb(), { username: "coord.amina", password: PW, ip: "1.1.1.1", now: t0 });
    if (a.kind !== "ok" || b.kind !== "ok") throw new Error("login");
    expect(a.token).not.toBe(b.token);
    logout(getDb(), a.token);
    expect(actorFrom(getDb(), a.token, t0)).toBeNull();
    expect(actorFrom(getDb(), b.token, t0)).not.toBeNull();
  });

  it("an expired session, an unknown token or no token is no Actor", () => {
    coord();
    const r = login(getDb(), { username: "coord.amina", password: PW, ip: "1.1.1.1", now: t0 });
    if (r.kind !== "ok") throw new Error(r.kind);
    expect(actorFrom(getDb(), r.token, later(SESSION_HOURS * 3_600_000 + 1))).toBeNull();
    expect(actorFrom(getDb(), "not-a-token", t0)).toBeNull();
    expect(actorFrom(getDb(), null, t0)).toBeNull();
  });

  it("the user is re-read on every request: disabling takes effect at once", () => {
    coord();
    const r = login(getDb(), { username: "coord.amina", password: PW, ip: "1.1.1.1", now: t0 });
    if (r.kind !== "ok") throw new Error(r.kind);
    disableUser(getDb(), "coord.amina");
    expect(actorFrom(getDb(), r.token, t0)).toBeNull();
    expect(login(getDb(), { username: "coord.amina", password: PW, ip: "1.1.1.1", now: t0 })).toEqual({ kind: "invalid" });
  });
});

describe("login backoff (no hard lockout)", () => {
  it("after 5 failures from one (username, IP) the next try waits, doubling, capped at 5 minutes; even the right password waits", () => {
    coord();
    for (let i = 0; i < 5; i++) login(getDb(), { username: "coord.amina", password: "wrong password!!", ip: "6.6.6.6", now: t0 });
    const r = login(getDb(), { username: "coord.amina", password: PW, ip: "6.6.6.6", now: t0 });
    expect(r).toEqual({ kind: "backoff", retry_after_s: 5 });
    // a failure after the wait doubles it
    expect(login(getDb(), { username: "coord.amina", password: "wrong password!!", ip: "6.6.6.6", now: later(5_000) }).kind).toBe("invalid");
    expect(login(getDb(), { username: "coord.amina", password: PW, ip: "6.6.6.6", now: later(5_000) })).toEqual({ kind: "backoff", retry_after_s: 10 });
    let t = 5_000;
    for (let i = 0; i < 10; i++) { t += 400_000; login(getDb(), { username: "coord.amina", password: "wrong password!!", ip: "6.6.6.6", now: later(t) }); }
    const capped = login(getDb(), { username: "coord.amina", password: PW, ip: "6.6.6.6", now: later(t) });
    expect(capped).toEqual({ kind: "backoff", retry_after_s: 300 });
  });
  it("another IP is not slowed down by someone else's failures, and a success resets", () => {
    coord();
    for (let i = 0; i < 5; i++) login(getDb(), { username: "coord.amina", password: "wrong password!!", ip: "6.6.6.6", now: t0 });
    expect(login(getDb(), { username: "coord.amina", password: PW, ip: "7.7.7.7", now: t0 }).kind).toBe("ok");
    expect(login(getDb(), { username: "coord.amina", password: PW, ip: "6.6.6.6", now: later(5_000) }).kind).toBe("ok");
    expect(login(getDb(), { username: "coord.amina", password: "wrong password!!", ip: "6.6.6.6", now: later(5_000) }).kind).toBe("invalid");
    expect(login(getDb(), { username: "coord.amina", password: PW, ip: "6.6.6.6", now: later(5_000) }).kind).toBe("ok");
  });
});

describe("Actor kinds and origin check", () => {
  it("SYSTEM and CITIZEN are fixed actors with no user", () => {
    expect(SYSTEM).toEqual({ kind: "system" });
    expect(CITIZEN).toEqual({ kind: "citizen" });
  });
  it("only an Origin on the allow-list passes; a missing Origin fails; the default allows only localhost:3000", () => {
    const req = (origin?: string) => new Request("http://localhost:3000/api/session", { method: "POST", headers: origin ? { origin } : {} });
    expect(originAllowed(req("http://localhost:3000"), {})).toBe(true);
    expect(originAllowed(req("http://127.0.0.1:3000"), {})).toBe(true);
    expect(originAllowed(req("http://evil.example"), {})).toBe(false);
    expect(originAllowed(req(), {})).toBe(false);
    expect(originAllowed(req("http://192.168.1.5:3000"), { ALLOWED_ORIGINS: "http://192.168.1.5:3000, http://localhost:3000" })).toBe(true);
    expect(originAllowed(req("http://localhost:3000"), { ALLOWED_ORIGINS: "http://192.168.1.5:3000" })).toBe(false);
  });
});
