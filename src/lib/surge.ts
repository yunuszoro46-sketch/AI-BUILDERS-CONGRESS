// M-E (owner, 7 Nov 2026; PLAN-v10 §9): SOS surge detection. An unusual rise in SOS in one 250 m cell: the SOS received
// in the last 10 minutes against that cell's own rate in the hour before. Server clock (received_at) only.
//
// Rule (SURGE_RULE, shown on screen): at least 3 SOS in the window, and P(X >= n) < 0.01 for a Poisson count whose mean
// is the cell's rate per 10 minutes in the hour before, never below 0.2 (about one an hour). Automatic, so it only flags
// (invariant 9): "Unusual surge: N SOS in 10 min" on Do this next and a red outline, a priority signal, on the map. It
// never sets a priority or opens anything.

import type Database from "better-sqlite3";
import type { Actor } from "./access";
import type { Area } from "./areas";
import { buildGrid } from "./grid";
import { IncidentError, incidentOf } from "./incidents";

export const SURGE_RULE = { windowMin: 10, baseMin: 60, minCount: 3, pMax: 0.01, floorPer10: 0.2 } as const;

export type SurgeRow = { lat: number; lon: number; received_at: string; kind: "sos" | "hazard" };
export type Surge = { cell: string; n: number; expected: number; p: number; since: string };

// P(X >= n) for X ~ Poisson(lambda).
export function poissonTail(n: number, lambda: number): number {
  if (n <= 0) return 1;
  let term = Math.exp(-lambda), below = 0;
  for (let k = 0; k < n; k++) { below += term; term *= lambda / (k + 1); }
  return Math.max(0, 1 - below);
}

export function detectSurges(rows: readonly SurgeRow[], cellAt: (lat: number, lon: number) => string | null, nowMs: number): Surge[] {
  const { windowMin, baseMin, minCount, pMax, floorPer10 } = SURGE_RULE;
  const from = nowMs - windowMin * 60_000;
  const baseFrom = from - baseMin * 60_000;
  const now = new Map<string, number>(), before = new Map<string, number>();
  for (const r of rows) {
    if (r.kind !== "sos") continue;
    const t = Date.parse(r.received_at);
    const cell = cellAt(r.lat, r.lon);
    if (!cell || !(t <= nowMs)) continue;
    if (t > from) now.set(cell, (now.get(cell) ?? 0) + 1);
    else if (t > baseFrom) before.set(cell, (before.get(cell) ?? 0) + 1);
  }
  const out: Surge[] = [];
  for (const [cell, n] of now) {
    const expected = Math.max(floorPer10, ((before.get(cell) ?? 0) * windowMin) / baseMin);
    const p = poissonTail(n, expected);
    if (n >= minCount && p < pMax) out.push({ cell, n, expected: Math.round(expected * 100) / 100, p, since: new Date(from).toISOString() });
  }
  return out.sort((a, b) => a.p - b.p);
}

// The surges in one area now, each with the incident of its latest SOS (for the card's one button). Coordinators only.
export function surgesFor(db: Database.Database, actor: Actor, area: Area, nowMs: number): (Surge & { latest_incident: string | null })[] {
  if (!actor || actor.kind !== "coordinator") throw new IncidentError("forbidden", "only a coordinator sees surges");
  const { windowMin, baseMin } = SURGE_RULE;
  const since = new Date(nowMs - (windowMin + baseMin) * 60_000).toISOString();
  const { west, south, east, north } = area.bbox;
  const rows = db.prepare("select id, lat, lon, received_at, kind from reports where kind = 'sos' and received_at >= ? and lat between ? and ? and lon between ? and ? order by received_at")
    .all(since, south, north, west, east) as (SurgeRow & { id: string })[];
  const { cellAt } = buildGrid(area.bbox);
  return detectSurges(rows, cellAt, nowMs).map((s) => {
    const latest = [...rows].reverse().find((r) => cellAt(r.lat, r.lon) === s.cell);
    return { ...s, latest_incident: latest ? incidentOf(db, latest.id) : null };
  });
}
