// S9a part 1 items 4-7 (Plan v10; invariant 11): the flood layer for /ops, for one area, live or REPLAY. Server only.
//
// Owns: putting the pieces together: the forecast (live from flood-feed.ts, or a saved REPLAY from data/replays/),
// the windows from its start, susceptibility (baseline or the teammate's model file), recent reports of water from
// the database (counts per cell only; no report's words leave the server), and a level with reasons per cell.
// Must not: write anything, or answer "no risk" when there is no forecast (it answers forecast_unavailable).

import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import feniFeatures from "../../data/areas/feni.cell-features.json";
import odFeatures from "../../data/areas/old-dhaka.cell-features.json";
import shFeatures from "../../data/areas/shyamoli.cell-features.json";
import feniReplay from "../../data/replays/feni-2024-08-19.json";
import odReplay from "../../data/replays/old-dhaka-2024-05-26.json";
import type { Actor } from "./access";
import type { Area } from "./areas";
import {
  cellRisk, HORIZONS, parseRainHourly, parseRiverDaily, rainWindows, REPORT_WINDOW_H, reportBoost, RIVERSIDE_M, riverWindows, RISK_VERSION,
  type CellRisk, type FloodReportRow, type Horizon, type Line, type Percentiles, type RainWindow,
} from "./flood";
import { floodFeed, RIVER_MIN_P50, type FloodFeedResult } from "./flood-feed";
import { extentLevel, type ExtentLevel } from "./flood-map";
import { chooseSusceptibility, type CellFeatures } from "./flood-susceptibility";
import { buildGrid } from "./grid";
import { IncidentError } from "./incidents";

const FEATURES: Record<string, Record<string, CellFeatures>> = { feni: feniFeatures.cells, "old-dhaka": odFeatures.cells, shyamoli: shFeatures.cells };
type ReplayDoc = typeof odReplay;
export const REPLAYS: Record<string, ReplayDoc> = { feni: feniReplay, "old-dhaka": odReplay };

// live: the latest forecast; replay: a saved past forecast; observed (F1.5): the rain that fell in that replay's 72 h.
export type FloodMode = "live" | "replay" | "observed";
export const FLOOD_MODES: readonly FloodMode[] = ["live", "replay", "observed"];

export type FloodBoard = {
  area: string;
  mode: FloodMode;
  version: string;
  label: Line; // "Latest forecast", "REPLAY: forecast of <date>" or "RAIN THAT FELL: <dates>"
  start: string; // the windows start here
  source: { rain: string; river: string | null; made_at: string | null; fetched_at: string; stale: boolean };
  rain: Record<Horizon, RainWindow>;
  river:
    | { usable: true; cell: { lat: number; lon: number }; note: string; pct: Percentiles; peak: Record<Horizon, number | null>; replay_note: boolean }
    | Extract<FloodFeedResult["river"], { usable: false }>;
  susceptibility: { kind: "baseline" | "model"; version: string; label: Line; model_error: string | null };
  cells: Record<string, Record<Horizon, CellRisk>>;
  extent: Record<Horizon, { level: ExtentLevel; reasons: Line[] }>; // M2: the HAND water level per time step
};

type Deps = { feed?: { get(area: Area): Promise<FloodFeedResult> }; now?: Date; modelDoc?: unknown };

function readModel(areaId: string): unknown {
  const p = path.resolve(process.cwd(), "data/areas", `${areaId}.flood-model.json`);
  if (!fs.existsSync(p)) return undefined;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return "not valid JSON";
  }
}

const dhakaLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(/ at /, ", ");

export async function floodBoard(db: Database.Database, actor: Actor, area: Area, mode: FloodMode, deps: Deps = {}): Promise<FloodBoard | { error: "forecast_unavailable" | "no_replay" }> {
  if (!actor || actor.kind !== "coordinator") throw new IncidentError("forbidden", "only a coordinator sees the flood risk layer");
  const now = deps.now ?? new Date();
  const modelDoc = "modelDoc" in deps ? deps.modelDoc : readModel(area.id);
  const features = FEATURES[area.id] ?? {};
  const grid = buildGrid(area.bbox);

  let start: string, label: Line, source: FloodBoard["source"], rain: Record<Horizon, RainWindow>, river: FloodBoard["river"];
  if (mode === "replay" || mode === "observed") {
    const r = REPLAYS[area.id];
    if (!r) return { error: "no_replay" };
    const hourly = parseRainHourly(mode === "observed" ? r.observed : r.rain);
    if (!hourly) return { error: "no_replay" };
    start = new Date(r.issued_at).toISOString();
    const end = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short" }).format(new Date(Date.parse(start) + 72 * 3_600_000));
    label = mode === "observed"
      ? { key: "fl_observed", vars: { from: dhakaLabel(r.issued_at), to: end, event: r.event } }
      : { key: "fl_replay", vars: { date: `${dhakaLabel(r.issued_at)} Dhaka (${r.event})` } };
    rain = rainWindows(hourly, start);
    const daily = r.river && parseRiverDaily({ daily: r.river.daily });
    // The same rule as the live feed: a cell whose median flow is under RIVER_MIN_P50 is not the river.
    river = !r.river || !daily || !r.river.percentiles
      ? { usable: false, reason: "no_cell" }
      : r.river.percentiles.p50 < RIVER_MIN_P50
        ? { usable: false, reason: "too_small", median: Math.round(r.river.percentiles.p50) }
        : { usable: true, cell: r.river.cell, note: area.river?.note ?? "", pct: r.river.percentiles, peak: riverWindows(daily, start), replay_note: true };
    source = { rain: mode === "observed" ? "ERA5 reanalysis via Open-Meteo" : "GFS via Open-Meteo (Previous Runs)", river: river.usable ? "GloFAS via Open-Meteo" : null, made_at: start, fetched_at: r.fetched_at, stale: false };
  } else {
    const f = await (deps.feed ?? floodFeed).get(area);
    if (!f.rain) return { error: "forecast_unavailable" };
    const hour = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
    start = hour.toISOString();
    label = { key: "fl_mode_live" };
    rain = rainWindows(f.rain.hourly, start);
    river = f.river.usable
      ? { usable: true, cell: f.river.cell, note: f.river.note, pct: f.river.pct, peak: riverWindows(f.river.daily, start), replay_note: false }
      : f.river;
    source = { rain: "GFS via Open-Meteo", river: river.usable ? "GloFAS via Open-Meteo" : null, made_at: f.rain.made_at, fetched_at: f.rain.fetched_at, stale: f.rain.stale || (f.river.usable && f.river.stale) };
  }

  const { sus, modelError } = chooseSusceptibility(modelDoc, features, grid.cells.map((c) => c.id));
  // Reports raise risk only on the latest forecast: today's reports say nothing about a 2024 replay.
  const since = new Date(now.getTime() - REPORT_WINDOW_H * 3_600_000).toISOString();
  const rows = mode === "live" ? (db.prepare("select lat, lon, received_at, hazard_type, note from reports where received_at >= ?").all(since) as FloodReportRow[]) : [];
  const boost = reportBoost(rows, grid.cellAt, now.getTime());

  const cells: FloodBoard["cells"] = {};
  for (const c of grid.cells) {
    const f = features[c.id];
    const riverside = !!f && f.river_m !== null && f.river_m <= RIVERSIDE_M;
    const s = sus.cells[c.id] ?? { p: 0, reasons: [] };
    cells[c.id] = Object.fromEntries(HORIZONS.map((h) => [h, cellRisk({
      rainMax24: rain[h].max24, rainMissing: rain[h].missing,
      river: river.usable ? river.peak[h] : null, riverPct: river.usable ? river.pct : null,
      riverside, sus: s, reports: boost[c.id] ?? 0, rainKind: mode === "observed" ? "observed" : "forecast",
    })])) as Record<Horizon, CellRisk>;
  }
  const extent = Object.fromEntries(HORIZONS.map((h) => [h, extentLevel({
    river: river.usable ? river.peak[h] : null, pct: river.usable ? river.pct : null, rainMax24: rain[h].max24,
  })])) as FloodBoard["extent"];
  return {
    area: area.id, mode, version: RISK_VERSION, label, start, source, rain, river, extent,
    susceptibility: { kind: sus.kind, version: sus.version, label: sus.label, model_error: modelError },
    cells,
  };
}
