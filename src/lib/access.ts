// S1 (plan v7): accounts, sessions and the Actor. Server only.
//
// Owns: password hashing (scrypt), creating and disabling accounts, login with backoff, session tokens, turning a
// session token into an Actor, logout, and the Origin allow-list used against CSRF.
// Must not: decide what an Actor may do (each module checks its own writes, N1), store a session token in clear
// (only its SHA-256), or lock an account out (failures slow down one username and IP pair; they never block it).
// To extend: a new role is a new Actor kind here plus a CHECK value in db.ts; the modules decide what it may do.

import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";

export const SESSION_HOURS = 12;
export const MIN_PASSWORD = 12;
export const SESSION_COOKIE = "qs_session";
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 } as const;
const BACKOFF_AFTER = 5; // failures before the first wait
const BACKOFF_FIRST_S = 5;
const BACKOFF_MAX_S = 300;
const DEFAULT_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];

export type Role = "coordinator" | "field_responder";

// Who is acting. Every module write takes one (N1). `system` is the server itself (the after-save assessment, the
// catch-up sweep); `citizen` is the anonymous report form. AI code never receives an Actor (N5).
export type Actor =
  | { kind: "coordinator"; userId: string; username: string; organisation: string }
  | { kind: "field_responder"; userId: string; username: string; organisation: string; team: string }
  | { kind: "system" }
  | { kind: "citizen" };

export const SYSTEM: Actor = Object.freeze({ kind: "system" }) as Actor;
export const CITIZEN: Actor = Object.freeze({ kind: "citizen" }) as Actor;

// ---- passwords ---------------------------------------------------------------------------------------------------

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0)) return false;
  const salt = Buffer.from(parts[4], "base64url");
  const expected = Buffer.from(parts[5], "base64url");
  if (salt.length === 0 || expected.length === 0) return false;
  const got = scryptSync(password, salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(got, expected);
}

// A fixed hash to compare against when the username is unknown, so a wrong username takes as long as a wrong password.
const DUMMY_HASH = hashPassword("not-a-real-password-" + randomUUID());

// ---- accounts ----------------------------------------------------------------------------------------------------

export type NewUser = { username: string; password: string; role: Role; organisation: string; team: string | null };

export function createUser(db: Database.Database, u: NewUser): string {
  if (u.role !== "coordinator" && u.role !== "field_responder") throw new Error("role: coordinator or field_responder");
  if (typeof u.password !== "string" || [...u.password].length < MIN_PASSWORD) throw new Error(`password: at least ${MIN_PASSWORD} characters`);
  if (u.role === "field_responder" && !u.team) throw new Error("team: required for a field responder");
  if (u.role === "coordinator" && u.team) throw new Error("team: a coordinator has no team");
  const id = randomUUID();
  db.prepare("insert into users (id, username, role, organisation, team, password_hash, created_at) values (?, ?, ?, ?, ?, ?, ?)").run(
    id, u.username, u.role, u.organisation, u.team, hashPassword(u.password), new Date().toISOString(),
  );
  return id;
}

export function disableUser(db: Database.Database, username: string): void {
  db.transaction(() => {
    const row = db.prepare("select id from users where username = ?").get(username) as { id: string } | undefined;
    if (!row) return;
    db.prepare("update users set disabled = 1 where id = ?").run(row.id);
    db.prepare("delete from sessions where user_id = ?").run(row.id);
  })();
}

// ---- login backoff (in memory, per process) ------------------------------------------------------------------------

type Failures = { count: number; until: number };
const failures = new Map<string, Failures>();
export function resetLoginBackoff(): void {
  failures.clear();
}
const backoffKey = (username: string, ip: string) => `${username.toLowerCase()}\u0000${ip}`;

function waitSeconds(count: number): number {
  if (count < BACKOFF_AFTER) return 0;
  return Math.min(BACKOFF_MAX_S, BACKOFF_FIRST_S * 2 ** (count - BACKOFF_AFTER));
}

// ---- sessions ----------------------------------------------------------------------------------------------------

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export type LoginResult = { kind: "ok"; token: string; expires_at: string; actor: Actor } | { kind: "invalid" } | { kind: "backoff"; retry_after_s: number };

type UserRow = { id: string; username: string; role: Role; organisation: string; team: string | null; password_hash: string; disabled: number };

function toActor(u: UserRow): Actor {
  return u.role === "coordinator"
    ? { kind: "coordinator", userId: u.id, username: u.username, organisation: u.organisation }
    : { kind: "field_responder", userId: u.id, username: u.username, organisation: u.organisation, team: u.team as string };
}

// A new token on every login (no session fixation). While a (username, IP) pair is waiting, even the right password
// waits: otherwise the wait would tell a guesser when they were right.
export function login(db: Database.Database, input: { username: string; password: string; ip: string; now?: Date }): LoginResult {
  const now = input.now ?? new Date();
  const key = backoffKey(input.username, input.ip);
  const f = failures.get(key);
  if (f && f.until > now.getTime()) return { kind: "backoff", retry_after_s: Math.ceil((f.until - now.getTime()) / 1000) };

  const user = db.prepare("select id, username, role, organisation, team, password_hash, disabled from users where username = ?").get(input.username) as UserRow | undefined;
  const ok = verifyPassword(input.password, user?.password_hash ?? DUMMY_HASH) && !!user && user.disabled === 0;
  if (!ok || !user) {
    const count = (f?.count ?? 0) + 1;
    failures.set(key, { count, until: now.getTime() + waitSeconds(count) * 1000 });
    return { kind: "invalid" };
  }
  failures.delete(key);
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + SESSION_HOURS * 3_600_000);
  db.prepare("insert into sessions (token_hash, user_id, created_at, expires_at) values (?, ?, ?, ?)").run(tokenHash(token), user.id, now.toISOString(), expires.toISOString());
  return { kind: "ok", token, expires_at: expires.toISOString(), actor: toActor(user) };
}

// The user is read again on every request, so disabling an account, or changing a role or team, applies at once.
export function actorFrom(db: Database.Database, token: string | null | undefined, now = new Date()): Actor | null {
  if (!token || token.length > 100) return null;
  const row = db
    .prepare(
      `select u.id, u.username, u.role, u.organisation, u.team, u.password_hash, u.disabled, s.expires_at
       from sessions s join users u on u.id = s.user_id where s.token_hash = ?`,
    )
    .get(tokenHash(token)) as (UserRow & { expires_at: string }) | undefined;
  if (!row || row.disabled !== 0 || Date.parse(row.expires_at) <= now.getTime()) return null;
  return toActor(row);
}

export function logout(db: Database.Database, token: string | null | undefined): void {
  if (token) db.prepare("delete from sessions where token_hash = ?").run(tokenHash(token));
}

// ---- HTTP helpers ----------------------------------------------------------------------------------------------------

// CSRF: a state-changing request that carries the session cookie must come from a page we serve. The allow-list comes
// from ALLOWED_ORIGINS (comma-separated), never from the request's own Host header. A missing Origin fails.
export function originAllowed(req: Request, env: Record<string, string | undefined> = process.env): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const list = env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean) : DEFAULT_ORIGINS;
  return list.includes(origin);
}

export function readSessionToken(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || null;
  }
  return null;
}

export function sessionCookie(token: string, expiresAt: string, secure: boolean): string {
  const maxAge = Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export const clearedSessionCookie = (secure: boolean) => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;

// The client address for the login backoff. Route handlers cannot see the socket address, and X-Forwarded-For is
// written by the client unless a trusted proxy sets it, so it is used only when TRUST_PROXY=1. Without it every caller
// shares one bucket per username (still a bounded wait, never a lockout).
export function clientIp(req: Request, env: Record<string, string | undefined> = process.env): string {
  if (env.TRUST_PROXY === "1") {
    const first = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (first) return first;
  }
  return "direct";
}

// What the browser may know about who is signed in: never ids, tokens or hashes.
export function publicActor(a: Actor) {
  if (a.kind === "coordinator") return { kind: a.kind, username: a.username, organisation: a.organisation, team: null };
  if (a.kind === "field_responder") return { kind: a.kind, username: a.username, organisation: a.organisation, team: a.team };
  return { kind: a.kind };
}
