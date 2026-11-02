import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { validateReport } from "@/lib/validate";
import { POST as postReport } from "./report/route";
import { GET as getReports } from "./reports/route";
import { GET as getStatus } from "./status/[id]/route";

// T16: optional SOS-only name, blood_group, age (plan section 1a contract change, schema version 3).

const PIN = "test-pin-1234";
const ID1 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1b01";
const ID2 = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1b02";
const SOS = {
  id: ID1,
  kind: "sos",
  device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10",
  created_at: "2026-11-03T10:00:00Z",
  lat: 23.7691,
  lon: 90.3668,
  accuracy_m: 12,
  location_source: "gnss",
  lang: "bn",
  app_version: "0.1.0",
};
const PROFILE = { name: "Rahim Uddin", blood_group: "O+", age: 34 };
const HAZARD = { ...SOS, id: ID2, kind: "hazard", hazard_type: "blocked", edge_id: "100-200-0" };

const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://gateway.test" + p, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const post = (b: unknown) => postReport(req("POST", "/api/report", b));
const reports = () => getReports(req("GET", "/api/reports", undefined, { "x-verifier-pin": PIN }));

beforeEach(() => { vi.stubEnv("VERIFIER_PIN", PIN); closeDb(); });
afterEach(() => { closeDb(); vi.unstubAllEnvs(); });

describe("validateReport: profile fields", () => {
  const ok = (extra: object) => validateReport({ ...SOS, ...extra });
  it("accepts all three, any one, or none, on an sos", () => {
    expect(ok(PROFILE).ok).toBe(true);
    expect(ok({ name: "A" }).ok).toBe(true);
    expect(ok({ blood_group: "unknown" }).ok).toBe(true);
    expect(ok({ age: 0 }).ok).toBe(true);
    expect(ok({}).ok).toBe(true);
  });
  it("keeps the fields in the result", () => {
    const r = ok(PROFILE);
    expect(r.ok && r.report).toMatchObject(PROFILE);
  });
  it("name: 1 to 60 code points (an emoji counts as one), must be a string", () => {
    expect(ok({ name: "a".repeat(60) }).ok).toBe(true);
    expect(ok({ name: "a".repeat(61) }).ok).toBe(false);
    expect(ok({ name: "😀".repeat(60) }).ok).toBe(true);
    expect(ok({ name: "😀".repeat(61) }).ok).toBe(false);
    expect(ok({ name: "" }).ok).toBe(false);
    expect(ok({ name: 5 }).ok).toBe(false);
    expect(ok({ name: null }).ok).toBe(false);
  });
  it("blood_group: only the eight groups or unknown", () => {
    for (const g of ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"]) expect(ok({ blood_group: g }).ok, g).toBe(true);
    for (const g of ["a+", "C+", "", "O", "O++", 5, null]) expect(ok({ blood_group: g }).ok, String(g)).toBe(false);
  });
  it("age: integer 0 to 120", () => {
    for (const a of [0, 1, 120]) expect(ok({ age: a }).ok, String(a)).toBe(true);
    for (const a of [-1, 121, 1.5, "30", null, Number.NaN, Infinity]) expect(ok({ age: a }).ok, String(a)).toBe(false);
  });
  it("a hazard may not carry any of them, and the reason names the field", () => {
    for (const f of [{ name: "x" }, { blood_group: "O+" }, { age: 3 }]) {
      const r = validateReport({ ...HAZARD, ...f });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toContain(Object.keys(f)[0]);
    }
  });
});

describe("gateway round trip (T16 Done-when)", () => {
  it("an SOS with the three fields is stored and returned by /api/reports, without device_id", async () => {
    expect((await post({ ...SOS, ...PROFILE })).status).toBe(200);
    const rows = (await (await reports()).json()).reports;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject(PROFILE);
    expect(rows[0].device_id).toBeUndefined();
    expect(JSON.stringify(rows)).not.toContain(SOS.device_id);
  });
  it("an SOS without them returns null for each (columns are always present)", async () => {
    await post(SOS);
    const row = (await (await reports()).json()).reports[0];
    expect(row).toMatchObject({ name: null, blood_group: null, age: null });
  });
  it("a hazard carrying one gets 400 naming the field, and nothing is stored", async () => {
    const res = await post({ ...HAZARD, blood_group: "O+" });
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toContain("blood_group");
    expect((getDb().prepare("select count(*) c from reports").get() as { c: number }).c).toBe(0);
  });
  it("repeat receipts are still byte-identical, and a repeat with different profile data changes nothing", async () => {
    const a = await (await post({ ...SOS, ...PROFILE })).text();
    const b = await (await post({ ...SOS, ...PROFILE })).text();
    const c = await (await post({ ...SOS, name: "Someone Else", age: 99 })).text();
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect((await (await reports()).json()).reports[0].name).toBe("Rahim Uddin");
  });
  it("/api/status does not return the profile", async () => {
    await post({ ...SOS, ...PROFILE });
    const res = await getStatus(req("GET", `/api/status/${ID1}`), { params: Promise.resolve({ id: ID1 }) });
    const body = await res.json();
    expect(body.name).toBeUndefined();
    expect(body.blood_group).toBeUndefined();
    expect(body.age).toBeUndefined();
  });
});

describe("schema (version 3 added the profile)", () => {
  it("a fresh database has the three profile columns (version 3 added them; T17 moved it to 4)", () => {
    const cols = (getDb().prepare("pragma table_info(reports)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["name", "blood_group", "age"]));
    expect(getDb().pragma("user_version", { simple: true })).toBeGreaterThanOrEqual(3);
  });
  it("the database itself refuses profile data on a hazard", () => {
    const db = getDb();
    const insert = (kind: string, extra: string) =>
      db.exec(`insert into reports (id, kind, device_id, created_at, lat, lon, accuracy_m, location_source, hazard_type, edge_id, name, lang, app_version, state, received_at, receipt)
        values ('${kind === "sos" ? ID1 : ID2}', '${kind}', 'd', 't', 1, 1, 1, 'gnss', ${kind === "hazard" ? "'blocked', 'e'" : "null, null"}, ${extra}, 'bn', 'v', 'received', 't', 'r')`);
    expect(() => insert("hazard", "'Name'")).toThrow(/constraint/i);
    expect(() => insert("sos", "'Name'")).not.toThrow();
  });
  it("a version 2 file is still refused with QS_OLD_SCHEMA, never opened or emptied", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qs-v2-"));
    const file = path.join(dir, "old.db");
    const old = new Database(file);
    old.exec("create table reports (id text primary key)");
    old.pragma("user_version = 2");
    old.close();
    vi.stubEnv("DB_PATH", file);
    closeDb();
    expect(() => getDb()).toThrow(/QS_OLD_SCHEMA|schema version 2/);
    const check = new Database(file, { readonly: true });
    expect(check.pragma("user_version", { simple: true })).toBe(2);
    check.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
