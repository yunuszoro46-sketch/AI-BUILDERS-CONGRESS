import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/lib/db";
import { saveReport } from "@/lib/reports";
import { listIncidents } from "@/lib/report-feed";
import { createMockProvider } from "@/lib/ai/mock";
import { assessReport, resetAssessLimiter } from "@/lib/assessments";
import type { Report } from "@/lib/validate";

// listIncidents: the responder feed. Every stored report, newest assessment context attached, most urgent first.
// It never returns the device id or the SOS profile fields.

const ID = (n: number) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f76${String(n).padStart(4, "0")}`;
const base: Omit<Report, "id"> = { kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: "2026-11-03T10:00:00Z", lat: 23.7691, lon: 90.3668, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0" };
const put = (n: number, extra: Partial<Report> = {}) => saveReport(getDb(), { ...base, id: ID(n), ...extra });

beforeEach(() => { closeDb(); resetAssessLimiter(); });
afterEach(() => closeDb());

describe("listIncidents", () => {
  it("is empty with no reports", () => {
    expect(listIncidents(getDb())).toEqual([]);
  });

  it("returns a report with no assessment as assessment: null, never an invented one", () => {
    put(1, { note: "crack in the wall" });
    const [one] = listIncidents(getDb());
    expect(one).toMatchObject({ id: ID(1), kind: "sos", note: "crack in the wall", state: "received", assessment: null });
  });

  it("attaches the stored assessment and marks it for human review", async () => {
    put(1, { note: "building collapsed, people trapped under the rubble" });
    await assessReport(getDb(), ID(1), { provider: createMockProvider() });
    const [one] = listIncidents(getDb());
    expect(one.assessment).not.toBeNull();
    expect(one.assessment?.status).toBe("ok");
    expect(one.assessment?.assessment.requires_human_review).toBe(true);
    expect(one.assessment?.provider).toBe("mock");
  });

  it("never returns the device id, name, blood group or age", () => {
    put(1, { name: "Rahim", blood_group: "O+", age: 40, note: "help" });
    const json = JSON.stringify(listIncidents(getDb()));
    for (const secret of ["device_id", "9d1e7a52", "Rahim", "blood_group", "O+", '"age"']) expect(json).not.toContain(secret);
  });

  it("orders most urgent first, then newest first; unassessed reports come after assessed ones of equal rank", async () => {
    put(1, { note: "small crack in a garden wall" });
    put(2, { note: "building collapsed, people trapped under the rubble" });
    put(3, { note: "no details" });
    for (const n of [1, 2]) await assessReport(getDb(), ID(n), { provider: createMockProvider() });
    const order = listIncidents(getDb()).map((i) => i.id);
    expect(order[0]).toBe(ID(2)); // the urgent one first
    expect(order.at(-1)).toBe(ID(3)); // never assessed: last
  });

  it("includes hazards with their edge and state so age and state stay visible (invariant 8)", () => {
    put(1, { kind: "hazard", hazard_type: "blocked", edge_id: "1-2-0" });
    const [h] = listIncidents(getDb());
    expect(h).toMatchObject({ kind: "hazard", hazard_type: "blocked", edge_id: "1-2-0", state: "received" });
    expect(typeof h.received_at).toBe("string");
  });
});
