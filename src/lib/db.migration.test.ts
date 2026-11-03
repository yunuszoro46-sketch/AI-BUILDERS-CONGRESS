import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb, SCHEMA_VERSION } from "./db";

// The one migration the gateway performs: schema 5 -> 6 (adds reports.review_status and the incident_events timeline).
// Any other version is still refused untouched. The migration runs in a single transaction and is safe to repeat.

const V5 = fs.readFileSync(path.join(import.meta.dirname, "__fixtures__/schema-v5.sql"), "utf8");
let dir: string;
let file: string;
const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f76${String(n).padStart(4, "0")}`;

function makeV5(): void {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.exec(V5);
  const ins = db.prepare(`insert into reports (id, kind, device_id, created_at, lat, lon, accuracy_m, location_source, lang, app_version, state, received_at, receipt, note)
    values (?, 'sos', 'd', '2026-11-03T10:00:00Z', 23.77, 90.37, 0, 'manual', 'en', 'v', 'received', ?, '{"node":"gateway"}', ?)`);
  ins.run(ID(1), "2026-11-03T10:00:05.000Z", "report with a good assessment");
  ins.run(ID(2), "2026-11-03T10:01:05.000Z", "report with a failed assessment");
  ins.run(ID(3), "2026-11-03T10:02:05.000Z", "report never assessed");
  db.prepare("insert into report_events (report_id, event, from_state, to_state, at) values (?, 'gateway_receipt', null, 'received', ?)").run(ID(1), "2026-11-03T10:00:05.000Z");
  const a = db.prepare(`insert into assessments (report_id, report_version, status, incident_type, priority, confidence, evidence, missing_information, possible_related_report_ids, recommended_human_action, requires_human_review, provider, model, prompt_version, failure_reason, attempts_total, latency_ms, created_at, assessed_at)
    values (?, 1, ?, ?, ?, ?, '["e"]', '["m"]', '[]', 'review', 1, 'mock', 'm', 'triage-v1', ?, 1, 5, ?, ?)`);
  a.run(ID(1), "ok", "fire", "urgent", 0.8, null, "2026-11-03T10:00:06.000Z", "2026-11-03T10:00:06.000Z");
  a.run(ID(2), "unavailable", "unclassified", "unknown", 0, "provider_unavailable", "2026-11-03T10:01:06.000Z", "2026-11-03T10:01:06.000Z");
  db.pragma("user_version = 5");
  db.close();
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-mig-"));
  file = path.join(dir, "gateway.db");
  vi.stubEnv("DB_PATH", file);
  closeDb();
});
afterEach(() => {
  closeDb();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("schema 5 -> 6", () => {
  it("the current version is 6", () => expect(SCHEMA_VERSION).toBe(6));

  it("upgrades a version 5 file in place and keeps every existing row", () => {
    makeV5();
    const db = getDb();
    expect(db.pragma("user_version", { simple: true })).toBe(6);
    expect((db.prepare("select count(*) c from reports").get() as { c: number }).c).toBe(3);
    expect((db.prepare("select count(*) c from assessments").get() as { c: number }).c).toBe(2);
    expect((db.prepare("select count(*) c from report_events").get() as { c: number }).c).toBe(1);
    expect((db.prepare("select note from reports where id = ?").get(ID(1)) as { note: string }).note).toBe("report with a good assessment");
    expect((db.prepare("select receipt from reports where id = ?").get(ID(1)) as { receipt: string }).receipt).toBe('{"node":"gateway"}');
  });

  it("backfills a timeline and a review status from what already happened, marked as written by the migration", () => {
    makeV5();
    const db = getDb();
    const status = (n: number) => (db.prepare("select review_status s from reports where id = ?").get(ID(n)) as { s: string }).s;
    const types = (n: number) => (db.prepare("select type from incident_events where incident_id = ? order by id").all(ID(n)) as { type: string }[]).map((r) => r.type);
    expect(types(1)).toEqual(["submitted", "assessment_generated", "review_pending"]);
    expect(status(1)).toBe("review_pending");
    expect(types(2)).toEqual(["submitted", "assessment_unavailable", "review_pending"]);
    expect(status(2)).toBe("review_pending");
    expect(types(3)).toEqual(["submitted"]);
    expect(status(3)).toBe("submitted");
    const first = db.prepare("select actor, note, created_at from incident_events where incident_id = ? order by id").get(ID(1)) as { actor: string; note: string; created_at: string };
    expect(first.actor).toBe("system");
    expect(first.note).toMatch(/migration/i);
    expect(first.created_at).toBe("2026-11-03T10:00:05.000Z"); // the real receipt time, not the migration time
  });

  it("is safe to repeat: opening the upgraded file again changes nothing", () => {
    makeV5();
    getDb();
    const count = () => (getDb().prepare("select count(*) c from incident_events").get() as { c: number }).c;
    const n = count();
    closeDb();
    expect(count()).toBe(n);
    expect(getDb().pragma("user_version", { simple: true })).toBe(6);
  });

  it("finishes a half-done upgrade (column or table already there) instead of failing", () => {
    makeV5();
    const raw = new Database(file);
    raw.exec("alter table reports add column review_status text not null default 'submitted'");
    raw.close();
    expect(getDb().pragma("user_version", { simple: true })).toBe(6);
    expect((getDb().prepare("select count(*) c from incident_events").get() as { c: number }).c).toBeGreaterThan(0);
  });

  it("is all or nothing: if the upgrade fails the file stays a working version 5 file", () => {
    makeV5();
    const raw = new Database(file);
    raw.exec("create table incident_events (wrong integer)"); // a table of the same name with another shape
    raw.close();
    expect(() => getDb()).toThrow();
    closeDb();
    const check = new Database(file);
    expect(check.pragma("user_version", { simple: true })).toBe(5);
    expect((check.prepare("select count(*) c from pragma_table_info('reports') where name = 'review_status'").get() as { c: number }).c).toBe(0);
    check.close();
  });

  it.each([4, 7])("a version %i file is still refused and left exactly as it was", (v) => {
    makeV5();
    const raw = new Database(file);
    raw.pragma(`user_version = ${v}`);
    raw.close();
    expect(() => getDb()).toThrow(new RegExp(`schema version ${v}`));
    closeDb();
    const check = new Database(file);
    expect(check.pragma("user_version", { simple: true })).toBe(v);
    check.close();
  });
});
