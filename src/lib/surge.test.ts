import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "./access";
import { areaById } from "./areas";
import { closeDb, getDb } from "./db";
import { buildGrid } from "./grid";
import { incidentOf } from "./incidents";
import { saveReport } from "./reports";
import { uiText } from "./strings";
import { detectSurges, poissonTail, SURGE_RULE, SURGE_RULE_VARS, surgesFor, type SurgeRow } from "./surge";
import { validateReport } from "./validate";

// M-E (owner, 7 Nov 2026): an unusual rise in SOS in one 250 m cell. Per cell: the SOS received in the last 10 minutes
// against that cell's own rate in the hour before (Poisson tail, p < 0.01, at least 3 SOS). Automatic, so it only flags:
// "Unusual surge: N SOS in 10 min" on Do this next, and a red outline (a priority signal) on the map.

const NOW = Date.parse("2026-11-07T20:00:00Z");
const at = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
const cellAt = () => "r1c1";
const sos = (minAgo: number): SurgeRow => ({ lat: 23.01, lon: 91.40, received_at: at(minAgo), kind: "sos" });

describe("the rule", () => {
  it("is written down and shown with every surge", () => {
    expect(SURGE_RULE).toEqual({ windowMin: 10, baseMin: 60, minCount: 3, pMax: 0.01, floorPer10: 0.2 });
    expect(uiText("su_rule", "en", SURGE_RULE_VARS)).toBe("Rule: 3 or more SOS in 10 minutes in one cell, far above that cell's rate in the 60 minutes before (Poisson, p < 0.01). Automatic; it only flags.");
  });
  it("Poisson tail P(X >= n)", () => {
    expect(poissonTail(0, 1)).toBe(1);
    expect(poissonTail(3, 0.2)).toBeCloseTo(0.00115, 5);
    expect(poissonTail(6, 2)).toBeCloseTo(0.0166, 4);
  });
  it.each([
    ["3 SOS in 10 min in a quiet cell: a surge", [sos(1), sos(4), sos(9)], 1],
    ["2 SOS: not enough", [sos(1), sos(4)], 0],
    ["3 SOS, but 11 minutes ago: outside the window", [sos(11), sos(12), sos(13)], 0],
    ["6 SOS in a cell that had 12 in the hour before: usual for it (p 0.017)", [...[1, 2, 3, 4, 5, 6].map(sos), ...Array.from({ length: 12 }, (_, i) => sos(15 + i * 4))], 0],
    ["7 SOS in that busy cell: a surge (p 0.005)", [...[1, 2, 3, 4, 5, 6, 7].map(sos), ...Array.from({ length: 12 }, (_, i) => sos(15 + i * 4))], 1],
    ["hazard reports do not count", [sos(1), sos(2), { ...sos(3), kind: "hazard" as const }], 0],
  ])("%s", (_n, rows, n) => expect(detectSurges(rows, cellAt, NOW)).toHaveLength(n));
  it("says the cell, the count, what was expected, and how unlikely", () => {
    expect(detectSurges([sos(1), sos(2), sos(3), sos(5)], cellAt, NOW)).toEqual([{ cell: "r1c1", n: 4, expected: 0.2, p: expect.closeTo(0.0000568, 6), since: at(10) }]);
  });
});

describe("surgesFor: from the database, for one area, coordinators only (N1)", () => {
  const COORD: Actor = { kind: "coordinator", userId: "u", username: "coord.amina", organisation: "x (simulated)" };
  const FENI = areaById("feni")!;
  beforeEach(() => closeDb());
  const save = (n: number, lat: number, lon: number) => {
    const id = `5b1f0c2a-7d3e-4c8b-9a6f-${String(n).padStart(12, "0")}`;
    const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: new Date().toISOString(), lat, lon, accuracy_m: 10, location_source: "gnss", lang: "en", app_version: "t", note: "SIMULATED: water rising" });
    if (!v.ok) throw new Error(v.reason);
    saveReport(getDb(), v.report);
    return id;
  };
  it("three SOS just received in one Feni cell: one surge there, with the incident of the latest report", () => {
    save(1, 23.0096, 91.4022); save(2, 23.0097, 91.4023); const last = save(3, 23.0096, 91.4021);
    const s = surgesFor(getDb(), COORD, FENI, Date.now() + 1000);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ cell: buildGrid(FENI.bbox).cellAt(23.0096, 91.4022), n: 3, latest_incident: incidentOf(getDb(), last) });
  });
  it("a field responder or citizen is refused", () => {
    expect(() => surgesFor(getDb(), { kind: "field_responder", userId: "f", username: "f", organisation: "x", team: "t" }, FENI, Date.now())).toThrow(/coordinator/);
  });
});
