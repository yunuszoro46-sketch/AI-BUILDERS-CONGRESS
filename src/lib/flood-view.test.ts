import { describe, expect, it } from "vitest";
import { areaById } from "./areas";
import type { CellRisk } from "./flood";
import type { FloodBoard } from "./flood-board";
import { FLOOD_COLORS, floodFeatures, floodSourceLine } from "./flood-view";
import { buildGrid } from "./grid";

// S9a part 1 item 6: the "Flood risk (forecast)" layer: one coloured cell per grid cell with its level and reasons, and
// the source line "GFS + GloFAS via Open-Meteo, made 06:00 · updated 12 min ago". Pure; safe in the browser.

const OD = areaById("old-dhaka")!;
const grid = buildGrid(OD.bbox);
const risk = (level: "low" | "high"): CellRisk => ({ level, reasons: [{ key: "fl_r_rain", vars: { mm: 128 } }, { key: "fl_r_river_near", vars: { m: 150 } }] });
const board = (over: Partial<FloodBoard> = {}): FloodBoard => ({
  area: "old-dhaka", mode: "live", version: "flood-rules-1", label: { key: "fl_mode_live" }, start: "2026-07-01T10:00:00.000Z",
  source: { rain: "GFS via Open-Meteo", river: "GloFAS via Open-Meteo", made_at: "2026-07-01T00:00:00.000Z", fetched_at: "2026-07-01T10:08:00.000Z", stale: false },
  rain: { 0: { total: 0, max24: 0, missing: 0 }, 24: { total: 0, max24: 0, missing: 0 }, 48: { total: 0, max24: 0, missing: 0 }, 72: { total: 0, max24: 0, missing: 0 } },
  river: { usable: false, reason: "unreachable" },
  susceptibility: { kind: "baseline", version: "baseline-1", label: { key: "fl_sus_baseline" }, model_error: null },
  cells: Object.fromEntries(grid.cells.map((c, i) => [c.id, { 0: risk("low"), 24: risk(i === 0 ? "high" : "low"), 48: risk("low"), 72: risk("low") }])) as FloodBoard["cells"],
  extent: { 0: { level: 0, reasons: [] }, 24: { level: 0, reasons: [] }, 48: { level: 0, reasons: [] }, 72: { level: 0, reasons: [] } },
  ...over,
});

describe("floodFeatures", () => {
  it("one polygon per cell for the chosen window, with its level, colour and a text naming the level and reasons", () => {
    const fc = floodFeatures(grid, board(), 24);
    expect(fc.features).toHaveLength(grid.cells.length);
    const first = fc.features[0];
    expect(first.properties).toMatchObject({ id: grid.cells[0].id, level: "high", color: FLOOD_COLORS.high });
    expect(first.properties.text).toBe("High flood risk, next 24 h: 128 mm of rain in 24 h (forecast) · 150 m from the river");
    expect(floodFeatures(grid, board(), 48).features[0].properties.level).toBe("low");
  });
  it("F1.5: with the rain that fell, the text says so, not 'next 24 h'", () => {
    expect(floodFeatures(grid, board({ mode: "observed" }), 24).features[0].properties.text).toMatch(/^High flood risk from the rain that fell in the first 24 h: /);
  });
  it("colours: one cyan scale, darker to brighter; never the priority colours (red, orange, yellow) and no green", () => {
    const all = Object.values(FLOOD_COLORS);
    expect(new Set(all).size).toBe(4);
    for (const c of all) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    const light = (hex: string) => [1, 3, 5].reduce((a, i) => a + parseInt(hex.slice(i, i + 2), 16), 0);
    expect(light(FLOOD_COLORS.low)).toBeLessThan(light(FLOOD_COLORS.moderate));
    expect(light(FLOOD_COLORS.moderate)).toBeLessThan(light(FLOOD_COLORS.high));
    expect(light(FLOOD_COLORS.high)).toBeLessThan(light(FLOOD_COLORS.very_high));
    for (const c of all) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      expect(b, c).toBeGreaterThanOrEqual(g * 0.9); // blue-cyan, not green
      expect(r, c).toBeLessThan(g); // not red, orange or yellow
    }
  });
});

describe("floodSourceLine (invariant 11: source and time, always)", () => {
  const now = Date.parse("2026-07-01T10:20:00Z");
  it("live: the sources, when the run was made (Dhaka time) and how old this copy is", () => {
    expect(floodSourceLine(board(), now)).toBe("GFS + GloFAS via Open-Meteo, made 06:00 · updated 12 min ago");
  });
  it("REPLAY: when the replayed forecast was issued (date and Dhaka time), never an 'updated' age that reads as fresh", () => {
    const b = board({ mode: "replay", source: { rain: "GFS via Open-Meteo (Previous Runs)", river: "GloFAS via Open-Meteo", made_at: "2024-05-26T12:00:00.000Z", fetched_at: "2026-11-07T09:00:00.000Z", stale: false } });
    expect(floodSourceLine(b, now)).toBe("GFS (Previous Runs) + GloFAS via Open-Meteo, issued 26 May 2024 18:00 Dhaka time (REPLAY)");
  });
  it("F1.5 rain that fell: its source and the dates it covers, and that it is not a forecast", () => {
    const b = board({ mode: "observed", source: { rain: "ERA5 reanalysis via Open-Meteo", river: null, made_at: "2024-08-19T12:00:00.000Z", fetched_at: "2026-11-07T09:00:00.000Z", stale: false } });
    expect(floodSourceLine(b, now)).toBe("ERA5 reanalysis via Open-Meteo, rain that fell from 19 Aug 2024 18:00 Dhaka time for 72 h (not a forecast)");
  });
  it("rain only, run time unknown, and a stale copy are all said", () => {
    const b = board({ source: { rain: "GFS via Open-Meteo", river: null, made_at: null, fetched_at: "2026-07-01T08:20:00.000Z", stale: true } });
    expect(floodSourceLine(b, now)).toBe("GFS via Open-Meteo, made run time not given by the source · updated 2 h ago · Open-Meteo could not be reached; this is the last copy.");
  });
});
