// S8 part 2, item 7: the 250 m report-coverage grid. Pure; safe in the browser.
//
// Owns: fixed 250 m cells over an area's box (the same cells every time) and each cell's state: no reports, reports not
// field-assessed (how many, the latest time, and whether a team is on site), or field-assessed (a team submitted a field
// observation or a rescued count there, and when).
// Must not: use people counts, estimate population or survivors, or carry any AI value. "No reports" is never "clear".
// Limitation: a point belongs to the cell it falls in, so two reports a few metres apart across a cell edge land in
// neighbouring cells; the incident markers, not the grid, say where an incident is.

import type { Bbox } from "./areas";
import { hhmmDhaka } from "./quake-view";
import { uiText } from "./strings";

export const CELL_M = 250;
export const GRID_LEGEND_NO_REPORTS = uiText("op_grid_no_reports", "en") as string; // the spec's exact words (§4)
const M_PER_DEG_LAT = 111_320;

export type Cell = { id: string; row: number; col: number; west: number; south: number; east: number; north: number };
// A cell as a closed GeoJSON polygon ([lon, lat]), for every map layer drawn per cell.
export function cellPolygon(c: { west: number; south: number; east: number; north: number }) {
  return { type: "Polygon" as const, coordinates: [[[c.west, c.south], [c.east, c.south], [c.east, c.north], [c.west, c.north], [c.west, c.south]]] as [number, number][][] };
}

export type Grid = { rows: number; cols: number; cells: Cell[]; cellAt: (lat: number, lon: number) => string | null };

export function buildGrid(box: Bbox): Grid {
  const dLat = CELL_M / M_PER_DEG_LAT;
  const dLon = CELL_M / (M_PER_DEG_LAT * Math.cos((((box.south + box.north) / 2) * Math.PI) / 180));
  const rows = Math.ceil((box.north - box.south) / dLat);
  const cols = Math.ceil((box.east - box.west) / dLon);
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      cells.push({ id: `r${row}c${col}`, row, col, west: box.west + col * dLon, south: box.south + row * dLat, east: box.west + (col + 1) * dLon, north: box.south + (row + 1) * dLat });
    }
  }
  const cellAt = (lat: number, lon: number) => {
    if (lat < box.south || lat > box.north || lon < box.west || lon > box.east) return null;
    const row = Math.min(rows - 1, Math.floor((lat - box.south) / dLat));
    const col = Math.min(cols - 1, Math.floor((lon - box.west) / dLon));
    return `r${row}c${col}`;
  };
  return { rows, cols, cells, cellAt };
}

export type CellState =
  | { state: "none" }
  | { state: "reports"; reports: number; latest: string; teamOnSiteAt: string | null }
  | { state: "field"; reports: number; latest: string | null; at: string };

type Timed = { lat: number; lon: number; at: string };
const later = (a: string | null, b: string) => (a === null || Date.parse(b) > Date.parse(a) ? b : a);

// reports: where reports came from. onSite: where a team marked itself on site (presence, not an assessment).
// observed: where a team submitted a field observation or a rescued count (owner, 7 Nov) — only these make a cell
// field-assessed, with the latest such time.
export function cellStates(grid: Grid, reports: { lat: number; lon: number; received_at: string }[], team: { onSite: Timed[]; observed: Timed[] }): Record<string, CellState> {
  const counts = new Map<string, { n: number; latest: string | null }>();
  for (const r of reports) {
    const id = grid.cellAt(r.lat, r.lon);
    if (!id) continue;
    const c = counts.get(id) ?? { n: 0, latest: null };
    counts.set(id, { n: c.n + 1, latest: later(c.latest, r.received_at) });
  }
  const latestIn = (points: Timed[]) => {
    const m = new Map<string, string>();
    for (const f of points) {
      const id = grid.cellAt(f.lat, f.lon);
      if (id) m.set(id, later(m.get(id) ?? null, f.at) as string);
    }
    return m;
  };
  const onSite = latestIn(team.onSite);
  const observed = latestIn(team.observed);
  const out: Record<string, CellState> = {};
  for (const cell of grid.cells) {
    const c = counts.get(cell.id);
    const at = observed.get(cell.id);
    out[cell.id] = at
      ? { state: "field", reports: c?.n ?? 0, latest: c?.latest ?? null, at }
      : c
        ? { state: "reports", reports: c.n, latest: c.latest as string, teamOnSiteAt: onSite.get(cell.id) ?? null }
        : { state: "none" };
  }
  return out;
}

// The grid as map polygons: each cell's state and a label that says it in words and times (Dhaka), so colour is never
// the only signal: "3 · 14:05" (reports, latest at), "3 · 14:05 · team on site", or "assessed 14:30".
export function gridFeatures(grid: Grid, states: Record<string, CellState>) {
  return {
    type: "FeatureCollection" as const,
    features: grid.cells.map((c) => {
      const s = states[c.id] ?? { state: "none" };
      const label =
        s.state === "reports" ? `${s.reports} · ${hhmmDhaka(s.latest) ?? ""}${s.teamOnSiteAt ? ` · ${uiText("op_grid_team_on_site", "en")}` : ""}`
        : s.state === "field" ? `${uiText("op_grid_assessed", "en")} ${hhmmDhaka(s.at) ?? ""}`
        : "";
      return {
        type: "Feature" as const,
        properties: { id: c.id, state: s.state, label },
        geometry: cellPolygon(c),
      };
    }),
  };
}
