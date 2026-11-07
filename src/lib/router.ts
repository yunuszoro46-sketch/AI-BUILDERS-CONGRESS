// The walking router (T10, library half). Pure; no I/O, no React.
//
// Owns: Dijkstra over graph.json with the plan's hazard rules, snapping a point to the graph,
// choosing the nearest destinations, and noticing when a sync changed the active route.
// Must not: decide what the screen says (strings.ts and the UI team do), fetch anything, or write the
// words "safe route". A route here is a suggestion based on reports; absence of a report is not safety
// (invariant 8). Hazard states come from the gateway: `received` is "reported", `confirmed` is verified.
// To extend: change edgePenalty() only, and its test. Nothing else may hold a multiplier.

import type { Graph, GraphEdge } from "./graph";
import { distanceM } from "./areas";

export class RouterError extends Error {
  constructor(msg: string) {
    super(`router: ${msg}`);
    this.name = "RouterError";
  }
}

export const WALK_SPEED_MPS = 1.2;
export const SNAP_MAX_M = 150;

export type HazardInput = {
  edge_id: string;
  hazard_type: "blocked" | "flood" | "fire";
  state: "received" | "confirmed";
  received_at: string;
  report_count: number;
};

export type HazardOnRoute = { edge_id: string; hazard_type: string; state: "received" | "confirmed"; received_at: string; age_s: number };

export type Route = {
  nodes: number[];
  edges: string[];
  len_m: number; // real length, no penalties
  walk_time_s: number; // len_m / 1.2, no penalties
  cost_s: number; // what the search minimised: sum(len_m x penalty) / 1.2
  hazards: HazardOnRoute[]; // reported or confirmed hazards the path runs over, with state and age
  coords: [number, number][]; // [lat, lon] to draw
};

// The only place the multipliers live. Plan section 4: no report 1, reported (received) 3, confirmed excluded.
// Automation may raise a penalty only through this function and its test; it can never lower one.
export function edgePenalty(state: "received" | "confirmed" | undefined): number {
  if (state === undefined) return 1;
  if (state === "received") return 3;
  if (state === "confirmed") return Infinity;
  throw new RouterError(`unknown hazard state ${JSON.stringify(state)}`);
}

class MinHeap {
  private a: [number, number][] = []; // [cost, node]
  get size() { return this.a.length; }
  private less(x: [number, number], y: [number, number]) { return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]); }
  push(item: [number, number]) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

const STRONGER = { received: 1, confirmed: 2 } as const;

export function buildRouter(graph: Graph, hazards: HazardInput[], opts: { now?: Date; hazards_as_of?: string } = {}) {
  const now = opts.now ?? new Date();
  const edgeById = new Map<string, GraphEdge>(graph.edges.map((e) => [e.id, e]));

  // One hazard per edge: the strongest state wins. Edge ids the graph does not have are listed, not dropped quietly.
  const byEdge = new Map<string, HazardInput>();
  const unknown = new Set<string>();
  for (const h of hazards) {
    edgePenalty(h.state); // throws on a state the contract does not have
    if (!edgeById.has(h.edge_id)) { unknown.add(h.edge_id); continue; }
    const cur = byEdge.get(h.edge_id);
    if (!cur || STRONGER[h.state] > STRONGER[cur.state]) byEdge.set(h.edge_id, h);
  }

  const adj = new Map<number, { to: number; edge: GraphEdge }[]>();
  for (const e of [...graph.edges].sort((x, y) => (x.id < y.id ? -1 : 1))) {
    (adj.get(e.u) ?? adj.set(e.u, []).get(e.u)!).push({ to: e.v, edge: e });
    (adj.get(e.v) ?? adj.set(e.v, []).get(e.v)!).push({ to: e.u, edge: e });
  }

  function search(from: number, to: number, useHazards: boolean): Route | null {
    if (!graph.nodes.has(from)) throw new RouterError(`unknown node ${from}`);
    if (!graph.nodes.has(to)) throw new RouterError(`unknown node ${to}`);
    const dist = new Map<number, number>([[from, 0]]);
    const prev = new Map<number, { node: number; edge: GraphEdge }>();
    const heap = new MinHeap();
    heap.push([0, from]);
    const done = new Set<number>();
    while (heap.size) {
      const [d, n] = heap.pop()!;
      if (done.has(n)) continue;
      done.add(n);
      if (n === to) break;
      for (const { to: m, edge } of adj.get(n) ?? []) {
        if (done.has(m)) continue;
        const p = useHazards ? edgePenalty(byEdge.get(edge.id)?.state) : 1;
        if (p === Infinity) continue;
        const nd = d + (edge.len_m * p) / WALK_SPEED_MPS;
        if (nd < (dist.get(m) ?? Infinity)) {
          dist.set(m, nd);
          prev.set(m, { node: n, edge });
          heap.push([nd, m]);
        }
      }
    }
    if (!done.has(to)) return null;

    const nodes = [to];
    const edges: GraphEdge[] = [];
    for (let n = to; n !== from; ) {
      const p = prev.get(n)!;
      edges.unshift(p.edge);
      nodes.unshift(p.node);
      n = p.node;
    }
    const lenM = edges.reduce((s, e) => s + e.len_m, 0);
    const coords: [number, number][] = [];
    const at = (id: number): [number, number] => [graph.nodes.get(id)!.lat, graph.nodes.get(id)!.lon];
    coords.push(at(nodes[0]));
    edges.forEach((e, i) => {
      if (e.geom) {
        const pts = nodes[i] === e.u ? e.geom : [...e.geom].reverse();
        for (const pt of pts.slice(1, -1)) coords.push(pt);
      }
      coords.push(at(nodes[i + 1]));
    });
    const onRoute: HazardOnRoute[] = [];
    for (const e of edges) {
      const h = byEdge.get(e.id);
      if (h) onRoute.push({ edge_id: h.edge_id, hazard_type: h.hazard_type, state: h.state, received_at: h.received_at, age_s: Math.max(0, Math.round((now.getTime() - Date.parse(h.received_at)) / 1000)) });
    }
    return {
      nodes,
      edges: edges.map((e) => e.id),
      len_m: lenM,
      walk_time_s: lenM / WALK_SPEED_MPS,
      cost_s: dist.get(to)!,
      hazards: onRoute,
      coords,
    };
  }

  return {
    hazards_as_of: opts.hazards_as_of ?? null,
    unknown_hazards: [...unknown].sort(),
    // null means: no route avoids the confirmed hazards.
    route: (from: number, to: number) => search(from, to, true),
    // The grey fallback: the plain shortest path, with the hazards on it marked in `hazards`.
    shortestIgnoringHazards: (from: number, to: number) => {
      const r = search(from, to, false);
      if (!r) return null;
      // search(..., false) used penalty 1 everywhere, so cost_s equals walk_time_s by construction.
      return r;
    },
  };
}

export type Snap = { ok: true; node: number; distance_m: number } | { ok: false; reason: string; nearest_distance_m: number | null };

// Nearest graph node, or a refusal. A point far from every street is not moved onto one without saying so.
export function snapToNode(graph: Graph, lat: number, lon: number, maxM: number = SNAP_MAX_M): Snap {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180)
    return { ok: false, reason: "bad coordinates", nearest_distance_m: null };
  let best: { id: number; d: number } | null = null;
  for (const n of graph.nodes.values()) {
    const d = distanceM(lat, lon, n.lat, n.lon);
    if (!best || d < best.d - 1e-6 || (Math.abs(d - best.d) <= 1e-6 && n.id < best.id)) best = { id: n.id, d };
  }
  if (!best) return { ok: false, reason: "the graph has no nodes", nearest_distance_m: null };
  if (best.d > maxM)
    return { ok: false, reason: `the nearest street point is ${Math.round(best.d)} m away, farther than the ${maxM} m limit`, nearest_distance_m: best.d };
  return { ok: true, node: best.id, distance_m: best.d };
}

export type FacilityLike = { id: string; lat: number; lon: number; verified_on: string | null };

// The destinations offered on the Route screen: nearest first, straight-line distance, verified ones only.
export function nearestFacilities<T extends FacilityLike>(list: T[], lat: number, lon: number, n = 3): (T & { distance_m: number })[] {
  return list
    .filter((f) => f.verified_on && Number.isFinite(f.lat) && Number.isFinite(f.lon))
    .map((f) => ({ ...f, distance_m: distanceM(lat, lon, f.lat, f.lon) }))
    .sort((a, b) => a.distance_m - b.distance_m || (a.id < b.id ? -1 : 1))
    .slice(0, n);
}

// Edge ids whose hazard appeared, vanished or changed state between two syncs.
export function changedEdgeIds(before: HazardInput[], after: HazardInput[]): string[] {
  const a = new Map(before.map((h) => [h.edge_id, h.state]));
  const b = new Map(after.map((h) => [h.edge_id, h.state]));
  const out: string[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) if (a.get(id) !== b.get(id)) out.push(id);
  return out;
}

// Redraw the active route only when it runs over a changed edge.
export function affectedByChange(route: Route, changed: string[]): boolean {
  const set = new Set(changed);
  return route.edges.some((e) => set.has(e));
}
