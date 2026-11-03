import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, SCHEMA_VERSION } from "./db";

// S2 / ADR 0005: schema 7 starts fresh. A file from schema 5 or 6 (or any other version) is refused before anything
// writes to it, and it stays byte for byte the same; nothing is migrated, emptied or deleted.

const dirs: string[] = [];
const tmpFile = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-s7-"));
  dirs.push(dir);
  return path.join(dir, "gateway.db");
};
const sha = (f: string) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");
afterEach(() => {
  closeDb();
  vi.unstubAllEnvs();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("schema 7", () => {
  it("a new file gets schema 7 with incidents, report_links, events, users and sessions", () => {
    const f = tmpFile();
    vi.stubEnv("DB_PATH", f);
    const db = getDb();
    expect(SCHEMA_VERSION).toBe(7);
    expect(db.pragma("user_version", { simple: true })).toBe(7);
    const tables = (db.prepare("select name from sqlite_master where type = 'table' order by name").all() as { name: string }[]).map((t) => t.name);
    expect(tables).toEqual(expect.arrayContaining(["reports", "report_events", "assessments", "incidents", "report_links", "events", "users", "sessions"]));
    expect(tables).not.toContain("incident_events");
    const cols = (db.prepare("select name from pragma_table_info('reports')").all() as { name: string }[]).map((c) => c.name);
    expect(cols).not.toContain("review_status");
  });

  it.each([
    ["schema 5 (the recorded fixture)", (f: string) => { const d = new Database(f); d.exec(fs.readFileSync(path.join(import.meta.dirname, "__fixtures__/schema-v5.sql"), "utf8")); d.close(); }],
    ["schema 6", (f: string) => { const d = new Database(f); d.exec("create table reports (id text primary key); insert into reports values ('x');"); d.pragma("user_version = 6"); d.close(); }],
  ])("a %s file is refused with QS_OLD_SCHEMA and left untouched", (_name, make) => {
    const f = tmpFile();
    make(f);
    const before = sha(f);
    vi.stubEnv("DB_PATH", f);
    expect(() => getDb()).toThrow(expect.objectContaining({ code: "QS_OLD_SCHEMA" }));
    expect(sha(f)).toBe(before);
    expect(fs.existsSync(f + "-wal")).toBe(false);
  });
});
