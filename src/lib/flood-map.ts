// M2 (spec F1-M2 items 7-9, 13): from the forecast to a HAND flood extent, each building's risk, and the impact strip.
// Pure; safe in the browser.
//
// Stage table (assumed, shown on screen): the river forecast's percentile of its own record picks a water level above
// the channel; heavy rain (BMD "heavy", 44 mm in 24 h) raises it one step. The extent at that level is the HAND polygon
// (data/hand.py). A building takes its cell's level, one higher when its ground is in the area's lowest quarter and it
// stands inside the current extent. Counts of mapped things only, never depth, people or money (invariant 12).

import type { Level, Line, Percentiles } from "./flood";
import { LEVELS } from "./flood";

export const STAGE_TABLE = [
  { pct: "p75", level: 0.5 },
  { pct: "p90", level: 1 },
  { pct: "p95", level: 2 },
  { pct: "p99", level: 3 },
] as const;
export type ExtentLevel = 0 | 0.5 | 1 | 2 | 3;
const STEPS: ExtentLevel[] = [0, 0.5, 1, 2, 3];
export const HEAVY_RAIN_MM = 44;
export const EXTENT_LABEL = "Approximate flood extent (HAND, 30 m elevation). Drains and embankments are not modelled.";

export function extentLevel(x: { river: number | null; pct: Percentiles | null; rainMax24: number }): { level: ExtentLevel; reasons: Line[] } {
  let i = 0;
  const reasons: Line[] = [];
  if (x.river !== null && x.pct) {
    STAGE_TABLE.forEach((row, k) => {
      const limit = x.pct?.[row.pct];
      if (typeof limit === "number" && x.river! >= limit) i = k + 1;
    });
    if (i > 0) reasons.push({ key: "fm_r_river", vars: { pct: Number(STAGE_TABLE[i - 1].pct.slice(1)), level: STEPS[i] } });
  }
  if (x.rainMax24 >= HEAVY_RAIN_MM && i < STEPS.length - 1) {
    i += 1;
    reasons.push({ key: "fm_r_rain_step" });
  }
  if (i > 0) reasons.push({ key: "fm_assumed" });
  return { level: STEPS[i], reasons };
}

export type BuildingFacts = { low: boolean; hand_m: number | null };
export function buildingRisk(cell: Level, b: BuildingFacts, level: ExtentLevel): Level {
  const inside = level > 0 && b.hand_m !== null && b.hand_m <= level;
  return b.low && inside ? LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(cell) + 1)] : cell;
}

export type Impact = { level_m: number; buildings: number; hospitals: number; road_km: number };
export type ExtentDoc = { label: string; method: string; sources: string[]; features: { properties: Impact; geometry: GeoJSON.Geometry | null }[] };
export function impactAt(doc: ExtentDoc, level: ExtentLevel): Impact | null {
  return level === 0 ? null : doc.features.find((f) => f.properties.level_m === level)?.properties ?? null;
}

// Item 13: the line above the map. Counts of mapped things for the selected time and water level; never people.
export function impactLine(doc: ExtentDoc, level: ExtentLevel, when: string): Line {
  const i = impactAt(doc, level);
  if (!i) return { key: "fm_impact_none", vars: { when } };
  return { key: i.hospitals === 1 ? "fm_impact_1" : "fm_impact", vars: { b: i.buildings, h: i.hospitals, km: Math.round(i.road_km * 10) / 10, level, when } };
}
