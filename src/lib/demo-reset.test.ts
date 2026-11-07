import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetDemo } from "../../scripts/demo-reset";
import { closeDb, getDb } from "./db";
import { moveAside } from "./demo-reset";

// S8 (owner, 7 Nov): `npm run demo:reset` keeps the current demo database (moved aside, never deleted), starts a fresh
// one, creates the demo users and seeds Old Dhaka with --assess, so the demo always starts from the same state.

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "qs-reset-"));
  dirs.push(d);
  return path.join(d, "gateway.db");
};
afterEach(() => {
  closeDb();
  vi.unstubAllEnvs();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const NOW = new Date("2026-11-07T12:34:56.000Z");

describe("moveAside", () => {
  it("renames the database and its -wal and -shm files with a time stamp; nothing is deleted", () => {
    const db = tmp();
    for (const s of ["", "-wal", "-shm"]) fs.writeFileSync(db + s, `old${s}`);
    const kept = moveAside(db, NOW);
    expect(kept).toBe(`${db}.before-reset-20261107T123456Z`);
    for (const s of ["", "-wal", "-shm"]) {
      expect(fs.existsSync(db + s)).toBe(false);
      expect(fs.readFileSync(kept + s, "utf8")).toBe(`old${s}`);
    }
  });
  it("with no database there is nothing to move", () => {
    expect(moveAside(tmp(), NOW)).toBeNull();
  });
  it("never overwrites an earlier copy", () => {
    const db = tmp();
    fs.writeFileSync(db, "first");
    const a = moveAside(db, NOW);
    fs.writeFileSync(db, "second");
    const b = moveAside(db, NOW);
    expect(b).not.toBe(a);
    expect(fs.readFileSync(a!, "utf8")).toBe("first");
    expect(fs.readFileSync(b!, "utf8")).toBe("second");
  });
});

describe("resetDemo", () => {
  it("keeps the old database, and the fresh one has the users and the assessed Old Dhaka and Feni seeds (F1) with link suggestions", async () => {
    const db = tmp();
    vi.stubEnv("DB_PATH", db);
    vi.stubEnv("AI_PROVIDER", "mock");
    getDb().exec("create table if not exists marker (x text); insert into marker values ('old data')");
    closeDb();
    const env = { DB_PATH: db, AI_PROVIDER: "mock", SEED_COORDINATOR_PASSWORD: "coordinator pass 1", SEED_RESPONDER_PASSWORD: "responder pass 1" };
    const out = await resetDemo({ env, now: NOW, serverRunning: async () => false });
    expect(out.keptAs).toBe(`${db}.before-reset-20261107T123456Z`);
    expect(out.posted).toBe(24);
    expect(out.failed).toBe(0);
    const count = (sql: string) => (getDb().prepare(sql).get() as { c: number }).c;
    expect(count("select count(*) c from users")).toBe(3);
    expect(count("select count(*) c from reports")).toBe(24);
    expect(count("select count(*) c from reports where lon > 91")).toBe(12); // Feni
    expect(count("select count(*) c from assessments")).toBe(24);
    expect(count("select count(*) c from suggestions where kind = 'link' and decision is null")).toBeGreaterThan(0);
    expect(count("select count(*) c from incidents")).toBe(24); // nothing linked automatically
    expect(getDb().prepare("select name from sqlite_master where name = 'marker'").get()).toBeUndefined();
    closeDb();
    const old = new (await import("better-sqlite3")).default(out.keptAs!);
    expect(old.prepare("select x from marker").get()).toEqual({ x: "old data" });
    old.close();
  });

  it("refuses while a server is running on the database, and changes nothing", async () => {
    const db = tmp();
    fs.writeFileSync(db, "in use");
    await expect(resetDemo({ env: { DB_PATH: db, SEED_COORDINATOR_PASSWORD: "a", SEED_RESPONDER_PASSWORD: "b" }, now: NOW, serverRunning: async () => true })).rejects.toThrow(/stop the server/);
    expect(fs.readFileSync(db, "utf8")).toBe("in use");
  });

  it("refuses an in-memory database or a missing DB_PATH", async () => {
    await expect(resetDemo({ env: { DB_PATH: ":memory:" }, now: NOW, serverRunning: async () => false })).rejects.toThrow(/DB_PATH/);
    await expect(resetDemo({ env: {}, now: NOW, serverRunning: async () => false })).rejects.toThrow(/DB_PATH/);
  });
});
