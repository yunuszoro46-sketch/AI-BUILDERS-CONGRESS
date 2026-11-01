import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "./db";

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "quakeshield-db-"));
  vi.stubEnv("DB_PATH", path.join(dir, "gateway.db"));
  closeDb();
});

afterEach(() => {
  closeDb();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

const ROW = {
  id: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01",
  kind: "sos",
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10",
  created_at: "2026-11-02T10:00:00.000Z",
  lat: 23.7,
  lon: 90.3,
  accuracy_m: 5,
  location_source: "gnss",
  lang: "bn",
  app_version: "0.1.0",
  state: "received",
  received_at: "2026-11-02T10:00:01.000Z",
  receipt: "{}",
};

function insert(db: ReturnType<typeof getDb>, over: Record<string, unknown> = {}) {
  const row = { ...ROW, ...over };
  const cols = Object.keys(row);
  db.prepare(
    `insert into reports (${cols.join(",")}) values (${cols.map((c) => "@" + c).join(",")})`,
  ).run(row);
}

describe("getDb", () => {
  it("uses WAL mode", () => {
    expect(getDb().pragma("journal_mode", { simple: true })).toBe("wal");
  });

  it("has the columns the plan names: state, received_at, cleared_reason", () => {
    const cols = (getDb().pragma("table_info(reports)") as { name: string }[]).map((c) => c.name);
    for (const name of ["id", "kind", "state", "received_at", "cleared_reason", "receipt"]) {
      expect(cols).toContain(name);
    }
  });

  it("returns the same connection every time", () => {
    expect(getDb()).toBe(getDb());
  });

  it("refuses a duplicate id", () => {
    const db = getDb();
    insert(db);
    expect(() => insert(db)).toThrow();
  });

  it("refuses a state outside received, acknowledged, confirmed, cleared", () => {
    expect(() => insert(getDb(), { state: "gateway" })).toThrow();
    expect(() => insert(getDb(), { id: "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a02", state: "saved" })).toThrow();
  });

  it("refuses a kind outside sos and hazard", () => {
    expect(() => insert(getDb(), { kind: "fire" })).toThrow();
  });

  it("keeps a committed row across close and reopen (restart)", () => {
    insert(getDb());
    closeDb();
    const row = getDb().prepare("select id, state from reports").get() as { id: string; state: string };
    expect(row).toEqual({ id: ROW.id, state: "received" });
  });
});
