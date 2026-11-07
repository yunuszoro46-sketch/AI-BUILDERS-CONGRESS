// S9a part 1 (Plan v10; CLAUDE.md invariant 11): flood risk per 250 m cell for the next 24, 48 and 72 h. Pure.
//
// Owns: checking Open-Meteo's rain (hourly) and river (daily) bodies, the rain and river windows, the points rule and
// the four levels, each with its top 3 reasons, and the report boost. Computed, deterministic and versioned
// (RISK_VERSION); never written by a language model. Every level says why, and a Low level is never "safe".
// Rule (flood-rules-1): rain points from the wettest 24 h in the window (BMD categories: 23 mm moderately heavy,
// 44 mm heavy, 89 mm very heavy); river points for riverside cells from the window's peak flow against the river's own
// record (75th, 90th percentile); susceptibility points from the baseline or the model. No rain and no high river
// means Low. Otherwise the sum gives the level: 0-1 Low, 2-3 Moderate, 4-5 High, 6+ Very high. Flood reports in the
// cell in the last 6 h raise it one level; reports never lower it.
// Must not: fetch (flood-feed.ts does), estimate people, or turn a missing value into a dry one.

export const RISK_VERSION = "flood-rules-1";
export const HORIZONS = [0, 24, 48, 72] as const; // M2: 0 = now (no rain yet; the river of the day)
export type Horizon = (typeof HORIZONS)[number];
export const LEVELS = ["low", "moderate", "high", "very_high"] as const;
export type Level = (typeof LEVELS)[number];
export type Line = { key: string; vars?: Record<string, string | number> };

export const RIVERSIDE_M = 500; // river points apply to cells whose centre is this close to the river
export const REPORT_WINDOW_H = 6;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const utc = (t: string) => (/[zZ]|[+-]\d\d:\d\d$/.test(t) ? t : `${t}Z`); // Open-Meteo answers in UTC when asked

// ---- Open-Meteo bodies ----------------------------------------------------------------------------------------------

export type RainHourly = { times: string[]; mm: (number | null)[] };

export function parseRainHourly(body: unknown): RainHourly | null {
  if (!isRecord(body) || !isRecord(body.hourly)) return null;
  const { time, precipitation } = body.hourly;
  if (!Array.isArray(time) || !Array.isArray(precipitation) || time.length !== precipitation.length) return null;
  const times: string[] = [];
  for (const t of time) {
    const ms = typeof t === "string" ? Date.parse(utc(t)) : NaN;
    if (!Number.isFinite(ms)) return null;
    times.push(new Date(ms).toISOString());
  }
  const mm: (number | null)[] = [];
  for (const v of precipitation) {
    if (v === null) mm.push(null);
    else if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1000) mm.push(v);
    else return null;
  }
  return { times, mm };
}

export type RiverDaily = { dates: string[]; q: (number | null)[] };

export function parseRiverDaily(body: unknown): RiverDaily | null {
  if (!isRecord(body) || !isRecord(body.daily)) return null;
  const { time, river_discharge } = body.daily;
  if (!Array.isArray(time) || !Array.isArray(river_discharge) || time.length !== river_discharge.length) return null;
  if (!time.every((t) => typeof t === "string" && /^\d{4}-\d\d-\d\d$/.test(t))) return null;
  if (!river_discharge.every((v) => v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0))) return null;
  return { dates: time as string[], q: river_discharge as (number | null)[] };
}

// ---- windows --------------------------------------------------------------------------------------------------------

export type RainWindow = { total: number; max24: number; missing: number };

export function rainWindows(r: RainHourly, startIso: string): Record<Horizon, RainWindow> {
  const start = Date.parse(startIso);
  const byHour = new Map(r.times.map((t, i) => [Date.parse(t), r.mm[i]]));
  const series: (number | null)[] = Array.from({ length: 72 }, (_, h) => byHour.get(start + h * 3_600_000) ?? null);
  const out = {} as Record<Horizon, RainWindow>;
  for (const H of HORIZONS) {
    const w = series.slice(0, H);
    const v = w.map((x) => x ?? 0);
    let max24 = 0;
    for (let i = 0; i + 24 <= H; i++) max24 = Math.max(max24, v.slice(i, i + 24).reduce((a, b) => a + b, 0));
    out[H] = { total: round1(v.reduce((a, b) => a + b, 0)), max24: round1(max24), missing: w.filter((x) => x === null).length };
  }
  return out;
}

export type Percentiles = { p50: number; p75: number; p90: number; p95?: number; p99?: number }; // p95/p99: M2 stage table

export function percentiles(values: readonly (number | null)[]): Percentiles | null {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (q: number) => v[Math.max(0, Math.ceil((q / 100) * v.length) - 1)];
  return { p50: at(50), p75: at(75), p90: at(90), p95: at(95), p99: at(99) };
}

// The highest daily flow on the days the window touches; null when the source gave none of them.
export function riverWindows(d: RiverDaily, startIso: string): Record<Horizon, number | null> {
  const start = Date.parse(startIso);
  const out = {} as Record<Horizon, number | null>;
  for (const H of HORIZONS) {
    const end = start + Math.max(H, 1) * 3_600_000; // "now" is the day it starts
    const touched = d.dates.map((day, i) => ({ s: Date.parse(`${day}T00:00:00Z`), q: d.q[i] })).filter((x) => x.s < end && x.s + 86_400_000 > start && x.q !== null);
    out[H] = touched.length ? Math.max(...touched.map((x) => x.q as number)) : null;
  }
  return out;
}

// REPLAY (scripts/flood-replay.ts): Open-Meteo's previous_dayK holds, for each hour, the value from a run made about
// K days before that hour. An hour L hours after the issue time needs a run at least L hours old, so K = ceil(L / 24):
// every value then comes from a run made at or before the issue time.
export const replayRunDay = (hoursAfterIssue: number) => Math.ceil(hoursAfterIssue / 24);

// ---- points and levels ----------------------------------------------------------------------------------------------

export const rainPoints = (mm24: number) => (mm24 >= 89 ? 3 : mm24 >= 44 ? 2 : mm24 >= 23 ? 1 : 0);
export const riverPoints = (q: number, p: Percentiles) => (q >= p.p90 ? 2 : q >= p.p75 ? 1 : 0);
export const susPoints = (p: number) => (p >= 0.67 ? 2 : p >= 0.34 ? 1 : 0);

export type CellSusceptibility = { p: number; reasons: Line[] };
export type CellInputs = {
  rainMax24: number;
  rainMissing: number;
  river: number | null; // the window's peak flow, m³/s
  riverPct: Percentiles | null; // null: no usable river forecast
  riverside: boolean;
  sus: CellSusceptibility;
  reports: number;
  rainKind?: "forecast" | "observed"; // F1.5: rain that fell (ERA5), same rule, its own words
};
export type CellRisk = { level: Level; reasons: Line[] };

export function cellRisk(c: CellInputs): CellRisk {
  const rain = rainPoints(c.rainMax24);
  const river = c.riverside && c.river !== null && c.riverPct ? riverPoints(c.river, c.riverPct) : 0;
  const sus = susPoints(c.sus.p);
  const score = rain + river === 0 ? 0 : rain + river + sus;
  let i = score >= 6 ? 3 : score >= 4 ? 2 : score >= 2 ? 1 : 0;
  if (c.reports > 0) i = Math.min(3, i + 1);
  const reasons: Line[] = [];
  if (c.reports > 0) reasons.push(c.reports === 1 ? { key: "fl_r_report_1" } : { key: "fl_r_reports", vars: { n: c.reports } });
  const obs = c.rainKind === "observed" ? "_obs" : "";
  reasons.push({ key: `${rain > 0 ? "fl_r_rain" : "fl_r_little_rain"}${obs}`, vars: { mm: Math.round(c.rainMax24) } });
  if (river > 0) reasons.push({ key: "fl_r_river_high", vars: { pct: river === 2 ? 90 : 75 } });
  reasons.push(...c.sus.reasons);
  // Missing hours are always said: the level was set as if they were dry.
  if (c.rainMissing > 0) return { level: LEVELS[i], reasons: [...reasons.slice(0, 2), { key: `fl_r_missing${obs}`, vars: { n: c.rainMissing } }] };
  return { level: LEVELS[i], reasons: reasons.slice(0, 3) };
}

// ---- reports --------------------------------------------------------------------------------------------------------

const WATER_EN = /\b(water|flood(s|ed|ing)?|waterlog(ged|ging)?|knee-deep|pani|bonna)\b/i;
const WATER_BN = /পানি|বন্যা|জলাবদ্ধ|জলমগ্ন/u;
export const mentionsWater = (text: string) => WATER_EN.test(text) || WATER_BN.test(text);

export type FloodReportRow = { lat: number; lon: number; received_at: string; hazard_type: string | null; note: string | null };

// Per cell: flood hazard reports and reports whose note mentions water, received in the last REPORT_WINDOW_H hours.
export function reportBoost(rows: readonly FloodReportRow[], cellAt: (lat: number, lon: number) => string | null, nowMs: number): Record<string, number> {
  const from = nowMs - REPORT_WINDOW_H * 3_600_000;
  const out: Record<string, number> = {};
  for (const r of rows) {
    const t = Date.parse(r.received_at);
    if (!(t >= from && t <= nowMs)) continue;
    if (r.hazard_type !== "flood" && !(r.note && mentionsWater(r.note))) continue;
    const id = cellAt(r.lat, r.lon);
    if (id) out[id] = (out[id] ?? 0) + 1;
  }
  return out;
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
