import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkJournalMode, closeDb, getDb, resolveDbPath } from "./db";

// F-12, F-9, F-13 (database side). Written against plan section 4, "Operations".

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "quakeshield-schema-"));
  file = path.join(dir, "gateway.db");
  vi.stubEnv("DB_PATH", file);
  closeDb();
});
afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

const BASE = {
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10",
  created_at: "2026-11-02T10:00:00.000Z",
  lat: 23.7,
  lon: 90.3,
  accuracy_m: 5,
  location_source: "gnss",
  lang: "bn",
  app_version: "0.1.0",
  received_at: "2026-11-02T10:00:01.000Z",
  receipt: "{}",
};
let n = 0;
function insert(kind: string, state: string) {
  const row = { ...BASE, id: `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e${String(++n).padStart(4, "0")}`, kind, state };
  const cols = Object.keys(row);
  getDb()
    .prepare(`insert into reports (${cols.join(",")}) values (${cols.map((c) => "@" + c).join(",")})`)
    .run(row);
}

describe("foreign keys and journal mode", () => {
  it("foreign_keys is on", () => {
    expect(getDb().pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("checkJournalMode accepts wal for a file database", () => {
    expect(() => checkJournalMode("wal", "/data/gateway.db")).not.toThrow();
  });

  it("checkJournalMode refuses any other mode for a file database, with a code", () => {
    for (const mode of ["delete", "truncate", "persist", "memory", "off", undefined]) {
      try {
        checkJournalMode(mode, "/data/gateway.db");
        expect.unreachable(`mode ${String(mode)} should be refused`);
      } catch (err) {
        expect((err as { code?: string }).code).toBe("QS_NO_WAL");
      }
    }
  });

  it("checkJournalMode lets an in-memory database be 'memory'", () => {
    expect(() => checkJournalMode("memory", ":memory:")).not.toThrow();
  });
});

describe("kind and state must agree (CHECK on kind, state)", () => {
  it.each([
    ["sos", "received"],
    ["sos", "acknowledged"],
    ["hazard", "received"],
    ["hazard", "confirmed"],
    ["hazard", "cleared"],
  ])("accepts %s in state %s", (kind, state) => {
    expect(() => insert(kind, state)).not.toThrow();
  });

  it.each([
    ["sos", "confirmed"],
    ["sos", "cleared"],
    ["hazard", "acknowledged"],
  ])("refuses %s in state %s", (kind, state) => {
    expect(() => insert(kind, state)).toThrow();
  });

  it("refuses to move an existing sos row to confirmed or cleared, and a hazard row to acknowledged", () => {
    insert("sos", "received");
    insert("hazard", "received");
    const db = getDb();
    expect(() => db.prepare("update reports set state = 'confirmed' where kind = 'sos'").run()).toThrow();
    expect(() => db.prepare("update reports set state = 'cleared' where kind = 'sos'").run()).toThrow();
    expect(() => db.prepare("update reports set state = 'acknowledged' where kind = 'hazard'").run()).toThrow();
  });
});

describe("schema version", () => {
  it("a fresh database is stamped with the current version", () => {
    expect(getDb().pragma("user_version", { simple: true })).toBeGreaterThanOrEqual(1);
  });

  it("an older database file is refused with QS_OLD_SCHEMA and left exactly as it was", () => {
    const old = new Database(file);
    old.exec("create table reports (id text primary key, state text); insert into reports values ('x', 'received');");
    old.close();
    try {
      getDb();
      expect.unreachable("should refuse an old schema");
    } catch (err) {
      expect((err as { code?: string }).code).toBe("QS_OLD_SCHEMA");
    }
    closeDb();
    const check = new Database(file, { readonly: true });
    expect(check.prepare("select id, state from reports").all()).toEqual([{ id: "x", state: "received" }]);
    check.close();
  });
});

describe("DB_PATH is resolved to an absolute path and printed when the database opens", () => {
  it("a relative DB_PATH becomes absolute", () => {
    vi.stubEnv("DB_PATH", "some/dir/gateway.db");
    expect(resolveDbPath()).toBe(path.resolve("some/dir/gateway.db"));
    expect(path.isAbsolute(resolveDbPath())).toBe(true);
  });

  it("no DB_PATH means gateway.db in the working directory, as an absolute path", () => {
    vi.stubEnv("DB_PATH", "");
    expect(resolveDbPath()).toBe(path.resolve("gateway.db"));
  });

  it(":memory: is left alone", () => {
    vi.stubEnv("DB_PATH", ":memory:");
    expect(resolveDbPath()).toBe(":memory:");
  });

  it("prints one line with the absolute path when a file database opens, not on every call", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    getDb();
    getDb();
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain(file);
    expect(String(log.mock.calls[0][0])).toContain("[quakeshield]");
  });

  it("prints nothing for an in-memory database", () => {
    vi.stubEnv("DB_PATH", ":memory:");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    getDb();
    expect(log).not.toHaveBeenCalled();
  });
});
