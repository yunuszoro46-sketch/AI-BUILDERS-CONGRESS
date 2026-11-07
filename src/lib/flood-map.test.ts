import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AREAS } from "./areas";
import { ASSUMED, buildingReasons, buildingRisk, extentLevel, impactAt, impactLine, STAGE_TABLE, type ExtentDoc } from "./flood-map";
import { percentiles } from "./flood";
import { buildGrid } from "./grid";
import { uiText } from "./strings";

// M2 (spec F1-M2 items 7-9, 13): which HAND flood extent a forecast points to, each building's risk, and the impact
// strip's counts. Pure; safe in the browser.

const PCT = { p50: 100, p75: 200, p90: 300, p95: 400, p99: 500 };

describe("stage table: the river forecast's percentile picks a HAND water level (assumed, shown on screen)", () => {
  it("is the written table p75 -> 0.5 m, p90 -> 1 m, p95 -> 2 m, p99 -> 3 m", () => {
    expect(STAGE_TABLE).toEqual([{ pct: "p75", level: 0.5 }, { pct: "p90", level: 1 }, { pct: "p95", level: 2 }, { pct: "p99", level: 3 }]);
  });
  it.each([
    ["river below p75, little rain: no extent", 150, 10, 0],
    ["river at p75", 200, 10, 0.5],
    ["river above p90", 350, 10, 1],
    ["river above p95", 450, 10, 2],
    ["river above p99", 600, 10, 3],
    ["heavy rain alone (44 mm in 24 h) raises one step: none -> 0.5 m", 150, 44, 0.5],
    ["heavy rain raises one step: 1 m -> 2 m", 350, 60, 2],
    ["never above 3 m", 600, 150, 3],
  ])("%s", (_n, river, rain, level) => expect(extentLevel({ river, pct: PCT, rainMax24: rain }).level).toBe(level));
  it("without a usable river, heavy rain alone gives 0.5 m; says why, and that the table is assumed", () => {
    const e = extentLevel({ river: null, pct: null, rainMax24: 120 });
    expect(e.level).toBe(0.5);
    expect(e.reasons).toEqual([{ key: "fm_r_rain_step", vars: { mm: 44 } }, ASSUMED]);
    expect(uiText(ASSUMED.key, "en", ASSUMED.vars)).toBe("Water levels from the forecast use an assumed table (p75 0.5 m, p90 1 m, p95 2 m, p99 3 m above the channel).");
    expect(extentLevel({ river: 350, pct: PCT, rainMax24: 0 }).reasons).toEqual([{ key: "fm_r_river", vars: { pct: 90, level: 1 } }, ASSUMED]);
    expect(uiText("fm_r_rain_step", "en", { mm: 44 })).toBe("heavy rain (44 mm or more in 24 h) raises the water level one step");
  });
  it("a record without p95/p99 (an older replay) can reach 1 m from the river, not more", () => {
    expect(extentLevel({ river: 600, pct: { p50: 100, p75: 200, p90: 300 }, rainMax24: 0 }).level).toBe(1);
  });
  it("percentiles now include p95 and p99", () => {
    expect(percentiles(Array.from({ length: 100 }, (_, i) => i + 1))).toEqual({ p50: 50, p75: 75, p90: 90, p95: 95, p99: 99 });
  });
});

describe("building risk: its cell's level, one higher when its ground is in the area's lowest quarter AND inside the current extent", () => {
  it.each([
    ["low ground, inside the extent: raised", "moderate", { low: true, hand_m: 0.4 }, 0.5, "high"],
    ["low ground, outside the extent: the cell's level", "moderate", { low: true, hand_m: 1.5 }, 0.5, "moderate"],
    ["inside the extent, not low ground: the cell's level", "moderate", { low: false, hand_m: 0.2 }, 0.5, "moderate"],
    ["no extent at all: the cell's level", "low", { low: true, hand_m: 0.1 }, 0, "low"],
    ["never above Very high", "very_high", { low: true, hand_m: 0.1 }, 1, "very_high"],
    ["no HAND value: the cell's level", "high", { low: true, hand_m: null }, 3, "high"],
  ] as const)("%s", (_n, cell, b, level, out) => expect(buildingRisk(cell, b, level)).toBe(out));
  it("its reasons say why (invariant 11)", () => {
    expect(buildingReasons("moderate", { low: true, hand_m: 0.4 }, 0.5)).toEqual([{ key: "fm_b_cell", vars: { level: "fl_level_moderate" } }, { key: "fm_b_raised", vars: { m: 0.5 } }]);
    expect(buildingReasons("moderate", { low: false, hand_m: 0.4 }, 0.5)).toEqual([{ key: "fm_b_cell", vars: { level: "fl_level_moderate" } }]);
  });
});

describe("the impact strip above the map (item 13): counts of mapped things for the selected time and level", () => {
  const doc = { label: "", method: "", sources: [], features: [0.5, 1, 2, 3].map((l, i) => ({ properties: { level_m: l, buildings: 100 * (i + 1), hospitals: i, road_km: 2.5 * (i + 1) }, geometry: null })) } as ExtentDoc;
  const say = (l: { key: string; vars?: Record<string, string | number> }) => uiText(l.key, "en", l.vars);
  it("with an extent: the counts, the level and the time, never people", () => {
    expect(say(impactLine(doc, 1, "+48 h"))).toBe("200 buildings in the likely flood extent · 1 hospital · 5 km of roads (at 1 m above the channel, +48 h; approximate, HAND; mapped buildings, never people)");
    expect(say(impactLine(doc, 3, "+72 h"))).toMatch(/^400 buildings in the likely flood extent · 3 hospitals · 10 km of roads/);
  });
  it("without one: says so, and that it does not mean no flooding", () => {
    expect(say(impactLine(doc, 0, "Now"))).toBe("No likely flood extent from this forecast at Now. This does not mean no flooding.");
  });
});

describe.each(AREAS.map((a) => [a.id, a] as const))("data/areas/%s.flood-extent.geojson (npm run area)", (id, area) => {
  const doc = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../data/areas/${id}.flood-extent.geojson`), "utf8")) as ExtentDoc;
  it("has the four levels, labelled, with counts of mapped things that grow with the level", () => {
    expect(doc.label).toBe(uiText("fm_extent_label", "en"));
    expect(uiText("fm_extent_label", "en")).toBe("Approximate flood extent (HAND, 30 m elevation). Drains and embankments are not modelled.");
    expect(doc.features.map((f) => f.properties.level_m)).toEqual([0.5, 1, 2, 3]);
    const b = doc.features.map((f) => f.properties.buildings);
    expect([...b].sort((x, y) => x - y)).toEqual(b);
    for (const f of doc.features) expect(Object.keys(f.properties).sort()).toEqual(["buildings", "hospitals", "level_m", "road_km"]);
  });
  it("the map serves the same file from public/map/areas/<id>/", () => {
    expect(fs.readFileSync(path.resolve(import.meta.dirname, `../../public/map/areas/${id}/flood-extent.geojson`), "utf8")).toBe(fs.readFileSync(path.resolve(import.meta.dirname, `../../data/areas/${id}.flood-extent.geojson`), "utf8"));
  });
  it("impactAt gives the counts for a level, and nothing for no extent", () => {
    expect(impactAt(doc, 1)).toEqual(doc.features[1].properties);
    expect(impactAt(doc, 0)).toBeNull();
  });
  it("its buildings file has a grid.ts cell for every building and never a depth", () => {
    const bdoc = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../public/map/areas/${id}/buildings.geojson`), "utf8"));
    const ids = new Set(buildGrid(area.bbox).cells.map((c) => c.id));
    expect(bdoc.features.length).toBeGreaterThan(100);
    for (const f of bdoc.features.slice(0, 500)) {
      expect(ids.has(f.properties.cell)).toBe(true);
      expect(Object.keys(f.properties).sort()).toEqual(["cell", "ground_m", "hand_m", "id", "levels", "low"]);
    }
  });
});
