// S9a part 1 item 6 (invariant 11): the "Flood risk (forecast)" map layer and its source line. Pure; safe in the browser.
// Colours: one cyan scale, darker to brighter as the risk rises (bright reads as "more" on the dark ops map). Never the
// priority colours (red, orange, yellow) and no green: Low is never shown as "fine".

import type { FloodBoard } from "./flood-board";
import type { Horizon, Level } from "./flood";
import type { Grid } from "./grid";
import { ageText } from "./incident-view";
import { hhmmDhaka } from "./quake-view";
import { uiText } from "./strings";

export const FLOOD_COLORS: Record<Level, string> = { low: "#164e63", moderate: "#0e7490", high: "#06b6d4", very_high: "#a5f3fc" };
// M2: the likely flood extent (HAND). Water blue, apart from the cyan risk scale; never a priority colour.
export const EXTENT_COLOR = "#3b82f6";
const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;

export function floodFeatures(grid: Grid, board: FloodBoard, h: Horizon) {
  return {
    type: "FeatureCollection" as const,
    features: grid.cells.flatMap((c) => {
      const r = board.cells[c.id]?.[h];
      if (!r) return [];
      const text = `${t(board.mode === "observed" ? "fl_cell_obs" : "fl_cell", { level: t(`fl_level_${r.level}`), h })}: ${r.reasons.map((x) => t(x.key, x.vars)).join(" · ")}`;
      return [{
        type: "Feature" as const,
        properties: { id: c.id, level: r.level, color: FLOOD_COLORS[r.level], text },
        geometry: { type: "Polygon" as const, coordinates: [[[c.west, c.south], [c.east, c.south], [c.east, c.north], [c.west, c.north], [c.west, c.south]]] },
      }];
    }),
  };
}

export function floodSourceLine(b: FloodBoard, nowMs: number): string {
  const source = b.source.river ? `${b.source.rain.replace(" via Open-Meteo", "")} + GloFAS via Open-Meteo` : b.source.rain;
  if ((b.mode === "replay" || b.mode === "observed") && b.source.made_at) {
    const d = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" }).format(new Date(b.source.made_at));
    const when = `${d} ${hhmmDhaka(b.source.made_at)}`;
    return b.mode === "observed" ? t("fl_source_observed", { source, from: when }) : t("fl_source_replay", { source, issued: when });
  }
  const made = (b.source.made_at && hhmmDhaka(b.source.made_at)) || t("fl_made_unknown");
  const line = t("fl_source", { source, made, age: ageText(b.source.fetched_at, nowMs) });
  return b.source.stale ? `${line} · ${t("fl_stale")}` : line;
}
