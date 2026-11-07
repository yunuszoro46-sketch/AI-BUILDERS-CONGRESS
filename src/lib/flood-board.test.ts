import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "./access";
import { areaById } from "./areas";
import { closeDb, getDb } from "./db";
import type { FloodFeedResult } from "./flood-feed";
import { floodBoard, REPLAYS } from "./flood-board";
import { buildGrid } from "./grid";
import { saveReport } from "./reports";
import { uiText } from "./strings";
import { validateReport } from "./validate";

// S9a part 1 items 4-7: what /ops gets for the flood layer: per cell and window (24/48/72 h) a level with its top 3
// reasons, the sources and their times, the susceptibility label, and the REPLAY label when replaying.

const COORD: Actor = { kind: "coordinator", userId: "u-c", username: "coord.amina", organisation: "Riverside Emergency Coordination (simulated)" };
const OD = areaById("old-dhaka")!;
const SH = areaById("shyamoli")!;
const NOW = new Date("2026-07-01T10:20:00Z");
const dryFrom = (startMs: number): FloodFeedResult => ({
  rain: { hourly: { times: Array.from({ length: 96 }, (_, i) => new Date(startMs + i * 3_600_000).toISOString()), mm: Array(96).fill(0) }, made_at: "2026-07-01T06:00:00.000Z", fetched_at: "2026-07-01T10:00:00.000Z", stale: false },
  river: { usable: false, reason: "unreachable" },
});
const dry = dryFrom(Date.parse("2026-07-01T00:00:00Z"));
const feed = (r: FloodFeedResult) => ({ get: async () => r });
const save = (id: string, lat: number, lon: number, note: string) => {
  const v = validateReport({ id, kind: "sos", device_id: "9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10", created_at: new Date().toISOString(), lat, lon, accuracy_m: 12, location_source: "gnss", lang: "en", app_version: "0.1.0", note, situation: "trapped" });
  if (!v.ok) throw new Error(v.reason);
  saveReport(getDb(), v.report);
};

beforeEach(() => closeDb());

describe("REPLAY (Old Dhaka, the GFS forecast issued 26 May 2024 18:00 Dhaka, before Cyclone Remal's rain)", () => {
  it("is labelled with its date and event, and uses the saved forecast, never today's", async () => {
    const b = await floodBoard(getDb(), COORD, OD, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    expect(REPLAYS["old-dhaka"]).toBeDefined();
    expect(b.mode).toBe("replay");
    expect(uiText(b.label.key, "en", b.label.vars)).toBe("REPLAY: forecast of 26 May 2024, 18:00 Dhaka (Cyclone Remal)");
    expect(b.start).toBe("2024-05-26T12:00:00.000Z");
    expect(b.rain[24].max24).toBeCloseTo(149.6, 1); // rebuilt only from runs made by 26 May 18:00 Dhaka
    expect(b.river).toMatchObject({ usable: true, peak: { 24: 110.94, 48: 425.58, 72: 526.23 }, replay_note: true });
  });
  it("every cell has a level and 1 to 3 reasons for each window; the river lifts riverside cells from 48 h", async () => {
    const b = await floodBoard(getDb(), COORD, OD, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    const ids = buildGrid(OD.bbox).cells.map((c) => c.id);
    expect(Object.keys(b.cells).sort()).toEqual([...ids].sort());
    for (const c of Object.values(b.cells)) for (const h of [24, 48, 72] as const) {
      expect(["low", "moderate", "high", "very_high"]).toContain(c[h].level);
      expect(c[h].reasons.length).toBeGreaterThanOrEqual(1);
      expect(c[h].reasons.length).toBeLessThanOrEqual(3);
    }
    const count = (h: 24 | 48 | 72, l: string) => Object.values(b.cells).filter((c) => c[h].level === l).length;
    expect(count(24, "very_high")).toBe(0);
    expect(count(48, "very_high")).toBeGreaterThan(0);
    expect(b.susceptibility).toMatchObject({ kind: "baseline", label: { key: "fl_sus_baseline" }, model_error: null });
  });
  it("today's reports never change the 2024 replay", async () => {
    save("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f791002", 23.7118, 90.4048, "water up to the stairs");
    const b = await floodBoard(getDb(), COORD, OD, "replay", { feed: feed(dry), now: new Date(), modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    expect(JSON.stringify(b.cells)).not.toMatch(/fl_r_report/);
  });
  it("an area without a saved replay says so", async () => {
    expect(await floodBoard(getDb(), COORD, SH, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined })).toEqual({ error: "no_replay" });
  });
});

describe("REPLAY (Feni, F1: the GFS forecast issued 19 Aug 2024 18:00 Dhaka, before the eastern Bangladesh floods)", () => {
  const FENI = areaById("feni")!;
  it("is labelled with its date and event; GloFAS's nearest cell is a stream (median 23 m³/s), so the river is not used and the screen says why", async () => {
    const b = await floodBoard(getDb(), COORD, FENI, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    expect(uiText(b.label.key, "en", b.label.vars)).toBe("REPLAY: forecast of 19 Aug 2024, 18:00 Dhaka (Eastern Bangladesh floods, Aug 2024)");
    expect(b.start).toBe("2024-08-19T12:00:00.000Z");
    expect(b.river).toEqual({ usable: false, reason: "too_small", median: 23 });
    expect(b.source.river).toBeNull();
    expect(Math.round(b.rain[72].total)).toBe(47); // what GFS forecast then, unadjusted
  });
  it("on rain alone (36 mm in the wettest 24 h) every cell is Low in every window: the forecast did not see the flood coming", async () => {
    const b = await floodBoard(getDb(), COORD, FENI, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    expect(b.rain[24].max24).toBeCloseTo(36.1, 1);
    expect(Object.keys(b.cells)).toHaveLength(buildGrid(FENI.bbox).cells.length);
    const levels = new Set(Object.values(b.cells).flatMap((c) => [c[24].level, c[48].level, c[72].level]));
    expect([...levels]).toEqual(["low"]);
  });
});

describe("F1.5: rain that fell (ERA5 reanalysis), on the same map as the forecast at the time", () => {
  const FENI = areaById("feni")!;
  it("Feni: labelled with its dates and as not a forecast; 118 mm in the first 24 h (120 in the wettest 24 h of 72) makes every cell Moderate (the forecast had them all Low)", async () => {
    const b = await floodBoard(getDb(), COORD, FENI, "observed", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    expect(b.mode).toBe("observed");
    expect(uiText(b.label.key, "en", b.label.vars)).toBe("RAIN THAT FELL: 19 Aug 2024, 18:00 Dhaka to 22 Aug (ERA5 reanalysis, not a forecast; Eastern Bangladesh floods, Aug 2024)");
    expect(b.source.rain).toBe("ERA5 reanalysis via Open-Meteo");
    expect(Math.round(b.rain[72].total)).toBe(231);
    expect(b.river).toEqual({ usable: false, reason: "too_small", median: 23 });
    expect(new Set(Object.values(b.cells).map((c) => c[24].level))).toEqual(new Set(["moderate"]));
    expect(Object.values(b.cells)[0][24].reasons[0]).toEqual({ key: "fl_r_rain_obs", vars: { mm: 118 } });
    expect(Object.values(b.cells)[0][72].reasons[0]).toEqual({ key: "fl_r_rain_obs", vars: { mm: 120 } });
  });
  it("an area without a saved replay has nothing to compare", async () => {
    expect(await floodBoard(getDb(), COORD, SH, "observed", { feed: feed(dry), now: NOW, modelDoc: undefined })).toEqual({ error: "no_replay" });
  });
});

describe("M2: the time steps now, +24, +48, +72 h, each with a HAND water level from the stage table", () => {
  it("Old Dhaka REPLAY (Remal): now none; +24 h 0.5 m (heavy rain); +48 h 2 m (river above p90, heavy rain); +72 h 3 m (above p95, heavy rain)", async () => {
    const b = await floodBoard(getDb(), COORD, OD, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    expect([0, 24, 48, 72].map((h) => b.extent[h as 0 | 24 | 48 | 72].level)).toEqual([0, 0.5, 2, 3]);
    expect(b.extent[48].reasons.map((r) => r.key)).toEqual(["fm_r_river", "fm_r_rain_step", "fm_assumed"]);
    expect(b.extent[48].reasons[0]).toEqual({ key: "fm_r_river", vars: { pct: 90, level: 1 } });
    expect(new Set(Object.values(b.cells).map((c) => c[0].level))).toEqual(new Set(["low"])); // no rain has fallen yet at the issue time
  });
  it("Feni: the forecast at the time gives no extent at any step; the rain that fell gives 0.5 m from +24 h", async () => {
    const FENI = areaById("feni")!;
    const f = await floodBoard(getDb(), COORD, FENI, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined });
    const o = await floodBoard(getDb(), COORD, FENI, "observed", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in f || "error" in o) throw new Error("no board");
    expect([0, 24, 48, 72].map((h) => f.extent[h as 0 | 24 | 48 | 72].level)).toEqual([0, 0, 0, 0]);
    expect([0, 24, 48, 72].map((h) => o.extent[h as 0 | 24 | 48 | 72].level)).toEqual([0, 0.5, 0.5, 0.5]);
  });
});

describe("who may see it", () => {
  it("only a coordinator (N1): a field responder or a citizen is refused", async () => {
    const field: Actor = { kind: "field_responder", userId: "u-f", username: "field.kestrel", organisation: "x", team: "t" };
    await expect(floodBoard(getDb(), field, OD, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined })).rejects.toMatchObject({ code: "forbidden" });
    await expect(floodBoard(getDb(), { kind: "citizen" } as Actor, OD, "replay", { feed: feed(dry), now: NOW, modelDoc: undefined })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("live", () => {
  it("dry forecast: every cell Low, each with its reason; sources and times; the river's absence is said", async () => {
    const b = await floodBoard(getDb(), COORD, OD, "live", { feed: feed(dry), now: NOW, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    expect(b.label).toEqual({ key: "fl_mode_live" });
    expect(b.start).toBe("2026-07-01T10:00:00.000Z");
    expect(b.source).toEqual({ rain: "GFS via Open-Meteo", river: null, made_at: "2026-07-01T06:00:00.000Z", fetched_at: "2026-07-01T10:00:00.000Z", stale: false });
    expect(b.river).toEqual({ usable: false, reason: "unreachable" });
    expect(Object.values(b.cells).every((c) => c[24].level === "low" && c[24].reasons[0].key === "fl_r_little_rain")).toBe(true);
  });
  it("no rain forecast and no copy: unavailable (never 'no flood risk')", async () => {
    expect(await floodBoard(getDb(), COORD, OD, "live", { feed: feed({ ...dry, rain: null }), now: NOW, modelDoc: undefined })).toEqual({ error: "forecast_unavailable" });
  });
  it("a report of water in the last 6 h raises its cell one level, with the count; the report's words never leave the server", async () => {
    save("3f2b1c9e-5a7d-4e61-9b0a-2c8d4f791001", 23.7118, 90.4048, "Knee-deep water in the lane, grandmother inside");
    const now = new Date();
    const b = await floodBoard(getDb(), COORD, OD, "live", { feed: feed(dryFrom(Math.floor(now.getTime() / 3_600_000) * 3_600_000)), now, modelDoc: undefined });
    if ("error" in b) throw new Error(b.error);
    const id = buildGrid(OD.bbox).cellAt(23.7118, 90.4048)!;
    expect(b.cells[id][24].level).toBe("moderate");
    expect(b.cells[id][24].reasons.slice(0, 2)).toEqual([{ key: "fl_r_report_1" }, { key: "fl_r_little_rain", vars: { mm: 0 } }]);
    expect(JSON.stringify(b)).not.toMatch(/grandmother|Knee-deep/);
  });
  it("the teammate's model file is used when it passes the checks, else the baseline with the reason", async () => {
    const ids = buildGrid(OD.bbox).cells.map((c) => c.id);
    const model = { model: "logistic-regression", version: "t1", features: ["elev_m"], scaler: { mean: [5], std: [1] }, coef: [-1], intercept: 0, cells: Object.fromEntries(ids.map((id) => [id, { elev_m: 4 }])), metrics: { auc: 0.7 } };
    const m = await floodBoard(getDb(), COORD, OD, "live", { feed: feed(dry), now: NOW, modelDoc: model });
    if ("error" in m) throw new Error(m.error);
    expect(m.susceptibility).toMatchObject({ kind: "model", model_error: null });
    const bad = await floodBoard(getDb(), COORD, OD, "live", { feed: feed(dry), now: NOW, modelDoc: { ...model, coef: [] } });
    if ("error" in bad) throw new Error(bad.error);
    expect(bad.susceptibility).toMatchObject({ kind: "baseline", model_error: expect.stringMatching(/coef/) });
  });
});
