import { uiText } from "./strings";
import { describe, expect, it } from "vitest";
import {
  cellRisk, mentionsWater, parseRainHourly, parseRiverDaily, percentiles, rainPoints, rainWindows, reportBoost, riverPoints,
  replayRunDay, riverWindows, RISK_VERSION, susPoints, type CellInputs,
} from "./flood";

// S9a part 1 (Plan v10; CLAUDE.md invariant 11): the flood risk per 250 m cell for the next 24, 48 and 72 h.
// Computed, deterministic and versioned; every level carries its reasons. Never written by a language model.

const hours = (from: string, mm: number[]) => {
  const t0 = Date.parse(from);
  return { times: mm.map((_, i) => new Date(t0 + i * 3_600_000).toISOString()), mm };
};

describe("Open-Meteo bodies are checked before use", () => {
  it("hourly rain: times and mm; a missing hour stays missing (null), never 0", () => {
    const body = { hourly: { time: ["2026-11-07T00:00", "2026-11-07T01:00"], precipitation: [1.5, null] } };
    expect(parseRainHourly(body)).toEqual({ times: ["2026-11-07T00:00:00.000Z", "2026-11-07T01:00:00.000Z"], mm: [1.5, null] });
  });
  it("hourly rain: anything else is not a forecast", () => {
    expect(parseRainHourly({})).toBeNull();
    expect(parseRainHourly({ hourly: { time: ["x"], precipitation: [1] } })).toBeNull();
    expect(parseRainHourly({ hourly: { time: ["2026-11-07T00:00"], precipitation: [1, 2] } })).toBeNull();
    expect(parseRainHourly({ hourly: { time: ["2026-11-07T00:00"], precipitation: [-1] } })).toBeNull();
  });
  it("daily river discharge: dates and m³/s", () => {
    expect(parseRiverDaily({ daily: { time: ["2024-05-28"], river_discharge: [425.58] } })).toEqual({ dates: ["2024-05-28"], q: [425.58] });
    expect(parseRiverDaily({ daily: { time: ["2024-05-28"] } })).toBeNull();
  });
});

describe("rain windows: from the forecast start, the total and the largest 24 h within the next 24, 48 and 72 h", () => {
  it("sums only hours at or after the start, and finds the wettest 24 h", () => {
    const r = hours("2026-07-01T00:00:00Z", [...Array(24).fill(1), ...Array(24).fill(4), ...Array(24).fill(0)]);
    const w = rainWindows(r, "2026-07-01T00:00:00Z");
    expect(w[24]).toEqual({ total: 24, max24: 24, missing: 0 });
    expect(w[48]).toEqual({ total: 120, max24: 96, missing: 0 });
    expect(w[72]).toEqual({ total: 120, max24: 96, missing: 0 });
  });
  it("hours the source did not give are counted as missing, not as dry", () => {
    const r = hours("2026-07-01T00:00:00Z", [5, null, ...Array(70).fill(0)]);
    expect(rainWindows(r, "2026-07-01T00:00:00Z")[24]).toEqual({ total: 5, max24: 5, missing: 1 });
    const short = hours("2026-07-01T00:00:00Z", Array(30).fill(1));
    expect(rainWindows(short, "2026-07-01T00:00:00Z")[72].missing).toBe(42);
  });
});

describe("river: percentiles from the record, and the highest flow in each window", () => {
  it("nearest-rank percentiles", () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentiles(v)).toEqual({ p50: 50, p75: 75, p90: 90, p95: 95, p99: 99 }); // p95/p99: M2 stage table
    expect(percentiles([])).toBeNull();
  });
  it("M2: 'now' (0 h) has no rain yet and the river of the day it starts", () => {
    const w = rainWindows({ times: ["2024-05-26T12:00:00Z"], mm: [9] }, "2024-05-26T12:00:00Z");
    expect(w[0]).toEqual({ total: 0, max24: 0, missing: 0 });
    expect(riverWindows({ dates: ["2024-05-26", "2024-05-27"], q: [108.4, 110.94] }, "2024-05-26T12:00:00Z")[0]).toBe(108.4);
  });
  it("the window's peak covers the days the window touches", () => {
    const d = { dates: ["2024-05-26", "2024-05-27", "2024-05-28", "2024-05-29"], q: [108.4, 110.94, 425.58, 526.23] };
    const w = riverWindows(d, "2024-05-26T12:00:00Z");
    expect(w[24]).toBe(110.94);
    expect(w[48]).toBe(425.58);
    expect(w[72]).toBe(526.23);
    expect(riverWindows(d, "2025-01-01T00:00:00Z")[24]).toBeNull();
  });
});

describe("points (table-driven; the thresholds are BMD's 24 h rain categories)", () => {
  it.each([
    [0, 0], [22.9, 0], [23, 1], [43.9, 1], [44, 2], [88.9, 2], [89, 3], [200, 3],
  ])("rain %s mm in 24 h -> %s", (mm, pts) => expect(rainPoints(mm)).toBe(pts));
  it.each([
    [100, 0], [287.4, 1], [373, 1], [373.1, 2], [526, 2],
  ])("river %s m³/s (p75 287.4, p90 373.1) -> %s", (q, pts) => expect(riverPoints(q, { p50: 168.4, p75: 287.4, p90: 373.1 })).toBe(pts));
  it.each([[0, 0], [0.33, 0], [0.34, 1], [0.66, 1], [0.67, 2], [1, 2]])("susceptibility %s -> %s", (p, pts) => expect(susPoints(p)).toBe(pts));
});

const pct = { p50: 168.4, p75: 287.4, p90: 373.1 };
const base = (over: Partial<CellInputs>): CellInputs => ({
  rainMax24: 0, rainMissing: 0, river: null, riverPct: pct, riverside: true, sus: { p: 0, reasons: [] }, reports: 0, ...over,
});
const lvl = (over: Partial<CellInputs>) => cellRisk(base(over)).level;

describe("cellRisk: one level per cell and window, with its top 3 reasons", () => {
  it.each([
    ["no rain, no high river: Low, whatever the cell is like", { sus: { p: 1, reasons: [] } }, "low"],
    ["moderate rain on an ordinary cell: Low", { rainMax24: 30 }, "low"],
    ["heavy rain on an ordinary cell: Moderate", { rainMax24: 50 }, "moderate"],
    ["very heavy rain on an ordinary cell: Moderate", { rainMax24: 120 }, "moderate"],
    ["very heavy rain on a susceptible cell: High", { rainMax24: 120, sus: { p: 0.5, reasons: [] } }, "high"],
    ["very heavy rain, river above p90, very susceptible riverside cell: Very high", { rainMax24: 120, river: 526, sus: { p: 0.9, reasons: [] } }, "very_high"],
    ["the river counts only for riverside cells", { rainMax24: 120, river: 526, riverside: false, sus: { p: 0.9, reasons: [] } }, "high"],
  ] as [string, Partial<CellInputs>, string][])("%s", (_name, over, level) => expect(lvl(over)).toBe(level));

  it("reasons are plain-word lines, strongest first, at most 3", () => {
    const r = cellRisk(base({ rainMax24: 128.3, river: 526.23, sus: { p: 0.8, reasons: [{ key: "fl_r_river_near", vars: { m: 150 } }, { key: "fl_r_buildings", vars: { n: 420 } }] } }));
    expect(r.reasons).toEqual([
      { key: "fl_r_rain", vars: { mm: 128 } },
      { key: "fl_r_river_high", vars: { pct: 90 } },
      { key: "fl_r_river_near", vars: { m: 150 } },
    ]);
  });
  it("F1.5: with the rain that fell (ERA5) instead of a forecast, the same rule, and the reasons say 'fell (ERA5)', never 'forecast'", () => {
    expect(cellRisk(base({ rainMax24: 120, rainKind: "observed" })).reasons[0]).toEqual({ key: "fl_r_rain_obs", vars: { mm: 120 } });
    expect(cellRisk(base({ rainMax24: 3, rainKind: "observed" })).reasons[0]).toEqual({ key: "fl_r_little_rain_obs", vars: { mm: 3 } });
    expect(cellRisk(base({ rainMax24: 120, rainKind: "observed" })).level).toBe(cellRisk(base({ rainMax24: 120 })).level);
    expect(uiText("fl_r_rain_obs", "en", { mm: 120 })).toBe("120 mm of rain fell in 24 h (ERA5 reanalysis)");
    expect(cellRisk(base({ rainMax24: 3, rainMissing: 2, rainKind: "observed" })).reasons).toContainEqual({ key: "fl_r_missing_obs", vars: { n: 2 } });
  });
  it("a Low cell still says why", () => {
    expect(cellRisk(base({ rainMax24: 3 })).reasons).toEqual([{ key: "fl_r_little_rain", vars: { mm: 3 } }]);
  });
  it("missing forecast hours are said, never hidden, even when there are three other reasons", () => {
    expect(cellRisk(base({ rainMax24: 3, rainMissing: 5 })).reasons).toContainEqual({ key: "fl_r_missing", vars: { n: 5 } });
    const full = cellRisk(base({ rainMax24: 120, river: 526, reports: 2, rainMissing: 5, sus: { p: 0.9, reasons: [{ key: "fl_r_river_near", vars: { m: 100 } }] } }));
    expect(full.reasons).toHaveLength(3);
    expect(full.reasons).toContainEqual({ key: "fl_r_missing", vars: { n: 5 } });
  });
  it("without a usable river forecast the river adds nothing and is not a reason", () => {
    const r = cellRisk(base({ rainMax24: 120, river: 526, riverPct: null }));
    expect(r.level).toBe("moderate");
    expect(r.reasons.some((x) => x.key.startsWith("fl_r_river_high"))).toBe(false);
  });
  it(`is versioned (${RISK_VERSION})`, () => expect(RISK_VERSION).toMatch(/^flood-rules-\d+$/));
});

describe("reports raise risk: one level, never lower, with the count (unverified)", () => {
  it("raises Low to Moderate and Very high stays Very high", () => {
    expect(lvl({ reports: 2 })).toBe("moderate");
    expect(lvl({ rainMax24: 120, river: 526, sus: { p: 0.9, reasons: [] }, reports: 3 })).toBe("very_high");
    expect(cellRisk(base({ reports: 3 })).reasons[0]).toEqual({ key: "fl_r_reports", vars: { n: 3 } });
  });
  it("counts flood hazard reports and reports that mention water, in this cell, in the last 6 hours", () => {
    const now = Date.parse("2026-07-01T12:00:00Z");
    const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
    const cellAt = (lat: number) => (lat > 23.71 ? "r1c0" : "r0c0");
    const reports = [
      { lat: 23.72, lon: 90.39, received_at: at(1), hazard_type: "flood", note: null },
      { lat: 23.72, lon: 90.39, received_at: at(2), hazard_type: null, note: "Knee-deep water in the lane" },
      { lat: 23.72, lon: 90.39, received_at: at(3), hazard_type: null, note: "সিঁড়ি পর্যন্ত পানি" },
      { lat: 23.72, lon: 90.39, received_at: at(7), hazard_type: "flood", note: null }, // too old
      { lat: 23.72, lon: 90.39, received_at: at(1), hazard_type: "fire", note: "smoke" }, // not water
      { lat: 23.70, lon: 90.39, received_at: at(1), hazard_type: "flood", note: null }, // another cell
    ];
    expect(reportBoost(reports, cellAt, now)).toEqual({ r1c0: 3, r0c0: 1 });
  });
  it.each([
    ["water up to the stairs", true], ["the lane is flooded", true], ["waterlogging since morning", true],
    ["রাস্তায় পানি জমেছে", true], ["এলাকা জলাবদ্ধ", true], ["pani uthse", true], ["fire in the market", false], ["waterproof bag", false],
  ])("mentionsWater(%j) is %s", (text, yes) => expect(mentionsWater(text)).toBe(yes));
});

describe("replayRunDay: a REPLAY uses only runs made at or before its issue time (no hindsight)", () => {
  it.each([[0, 0], [1, 1], [23, 1], [24, 1], [25, 2], [48, 2], [49, 3], [71, 3]])("hour %s after issue -> previous_day%s", (L, k) => expect(replayRunDay(L)).toBe(k));
});
