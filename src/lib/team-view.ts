// S8b (owner, 7 Nov 2026; CLAUDE.md invariant 7 as amended): what the citizen's page says about the team, when
// "Signal the team" appears, and the SIMULATED demo walk along the street graph. Pure; safe in the browser.
//
// Rules: a team is "on the way" only when its mission is en route (citizenMission in team.ts decides that from the
// mission's own status). Distance and time are always labelled estimates. An update older than STALE_MIN minutes says
// it may be out of date. When the mission ends the line changes; it does not disappear. "Help is coming" is never said.

import { distanceM } from "./areas";
import type { Graph } from "./graph";
import { buildRouter, snapToNode } from "./router";

export const STALE_MIN = 5;
export const SIGNAL_NEAR_M = 100;
const WALK_SNAP_M = 500; // the walk's ends must be this close to a street

export type CitizenMission = {
  team: string; // without "(simulated)": the screen adds the SIMULATED label
  simulated: true;
  state: "en_route" | "on_site" | "completed" | "aborted";
  updated_at: string; // the team's last update: a position or a mission step
  distance_m: number | null;
  distance_kind: "straight_line" | null;
  eta_min: number | null;
  team_position: { lat: number; lon: number; source: "gps" | "simulated" | "base" } | null;
};

type Line = { key: string; vars?: Record<string, string | number> };
export type TeamLine = { headline: Line; detail: Line | null; age: (Line & { stale: boolean }) | null };

export function teamLine(m: CitizenMission | null, nowMs: number): TeamLine | null {
  if (!m) return null;
  if (m.state === "completed") return { headline: { key: "tv_complete" }, detail: null, age: null };
  if (m.state === "aborted") return { headline: { key: "tv_stopped" }, detail: null, age: null };
  const s = Math.max(0, Math.floor((nowMs - Date.parse(m.updated_at)) / 1000));
  const age = s > STALE_MIN * 60 ? { key: "tv_stale", vars: { n: Math.floor(s / 60) }, stale: true } : s < 60 ? { key: "tv_updated_s", vars: { n: s }, stale: false } : { key: "tv_updated_min", vars: { n: Math.floor(s / 60) }, stale: false };
  if (m.state === "on_site") return { headline: { key: "tv_arrived", vars: { team: m.team } }, detail: null, age };
  const detail = m.distance_m !== null && m.eta_min !== null ? { key: "tv_distance", vars: { m: m.distance_m, min: m.eta_min } } : null;
  return { headline: { key: "tv_on_the_way", vars: { team: m.team } }, detail, age };
}

// The gateway clock minus the phone clock, from a response's server_time. 0 when there is none.
export function clockOffsetMs(serverTime: string | undefined | null, localMs: number): number {
  const t = serverTime ? Date.parse(serverTime) : NaN;
  return Number.isFinite(t) ? t - localMs : 0;
}

// Team names in the demo end in "(simulated)"; the screen shows its own SIMULATED label instead.
export const teamShort = (name: string) => name.replace(/\s*\(simulated\)\s*$/i, "");

export function canSignal(m: CitizenMission | null): boolean {
  if (!m) return false;
  if (m.state === "on_site") return true;
  return m.state === "en_route" && m.distance_m !== null && m.distance_m <= SIGNAL_NEAR_M;
}

// The SIMULATED walk: the shortest street route from `from` to `to`, as points about `stepM` apart. Null when either end
// is too far from a street. Used only by the labelled demo switch on /field; never a real position.
export function walkPoints(graph: Graph, from: { lat: number; lon: number }, to: { lat: number; lon: number }, stepM: number): { lat: number; lon: number }[] | null {
  const a = snapToNode(graph, from.lat, from.lon, WALK_SNAP_M);
  const b = snapToNode(graph, to.lat, to.lon, WALK_SNAP_M);
  if (!a.ok || !b.ok) return null;
  const route = buildRouter(graph, []).shortestIgnoringHazards(a.node, b.node);
  if (!route) return null;
  const coords = route.coords.length ? route.coords : [[graph.nodes.get(a.node)!.lat, graph.nodes.get(a.node)!.lon] as [number, number]];
  const out = [{ lat: coords[0][0], lon: coords[0][1] }];
  let carry = 0;
  for (let i = 1; i < coords.length; i++) {
    const p = coords[i - 1], q = coords[i];
    const len = distanceM(p[0], p[1], q[0], q[1]);
    let at = stepM - carry;
    while (at <= len) {
      const f = at / len;
      out.push({ lat: p[0] + (q[0] - p[0]) * f, lon: p[1] + (q[1] - p[1]) * f });
      at += stepM;
    }
    carry = len - (at - stepM);
  }
  const end = coords[coords.length - 1];
  const last = out[out.length - 1];
  if (last.lat !== end[0] || last.lon !== end[1]) out.push({ lat: end[0], lon: end[1] });
  return out;
}
