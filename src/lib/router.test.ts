import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseGraph, type Graph } from "./graph";
import {
  affectedByChange,
  buildRouter,
  changedEdgeIds,
  edgePenalty,
  nearestFacilities,
  RouterError,
  snapToNode,
  SNAP_MAX_M,
  WALK_SPEED_MPS,
  type HazardInput,
} from "./router";

// T10 (library half): Dijkstra with the plan's hazard rules. Expected paths come from the hand-computed
// fixture written in T09; an independent Floyd-Warshall here checks plain shortest paths.

const root = path.resolve(import.meta.dirname, "../..");
const fixtureJson = JSON.parse(fs.readFileSync(path.join(root, "src/lib/__fixtures__/graph20.json"), "utf8"));
const g: Graph = parseGraph(fixtureJson);
const NOW = new Date("2026-11-03T10:10:00.000Z");

const hz = (edge_id: string, state: "received" | "confirmed", received_at = "2026-11-03T10:00:00.000Z"): HazardInput => ({
  edge_id,
  hazard_type: "blocked",
  state,
  received_at,
  report_count: 1,
});

describe("edgePenalty: the only place the multipliers live", () => {
  it("is 1 with no report, 3 for reported, Infinity for confirmed", () => {
    expect(edgePenalty(undefined)).toBe(1);
    expect(edgePenalty("received")).toBe(3);
    expect(edgePenalty("confirmed")).toBe(Infinity);
  });
  it("refuses a state it does not know, including cleared (a cleared edge is not in the list at all)", () => {
    expect(() => edgePenalty("cleared" as never)).toThrow(RouterError);
    expect(() => edgePenalty("maybe" as never)).toThrow(RouterError);
  });
  it("walking speed is 1.2 m/s", () => expect(WALK_SPEED_MPS).toBe(1.2));
});

describe("hand-computed paths on the 20-node fixture", () => {
  for (const p of fixtureJson.expected_paths) {
    it(p.name, () => {
      const hazards = [...p.excluded.map((e: string) => hz(e, "confirmed")), ...p.penalised.map((e: string) => hz(e, "received"))];
      const r = buildRouter(g, hazards, { now: NOW }).route(p.from, p.to);
      if (p.nodes === null) {
        expect(r).toBeNull();
      } else {
        expect(r?.nodes).toEqual(p.nodes);
        expect(r?.len_m).toBe(p.cost_m);
      }
    });
  }
});

describe("plain shortest paths agree with an independent Floyd-Warshall", () => {
  it("for every pair of the 20 nodes", () => {
    const ids = [...g.nodes.keys()];
    const d = new Map<string, number>();
    const key = (a: number, b: number) => `${a}>${b}`;
    for (const a of ids) for (const b of ids) d.set(key(a, b), a === b ? 0 : Infinity);
    for (const e of g.edges) { d.set(key(e.u, e.v), e.len_m); d.set(key(e.v, e.u), e.len_m); }
    for (const k of ids) for (const a of ids) for (const b of ids) {
      const via = d.get(key(a, k))! + d.get(key(k, b))!;
      if (via < d.get(key(a, b))!) d.set(key(a, b), via);
    }
    const router = buildRouter(g, [], { now: NOW });
    for (const a of ids) for (const b of ids) {
      const r = router.route(a, b)!;
      expect(r.len_m, `${a}->${b}`).toBeCloseTo(d.get(key(a, b))!, 6);
    }
  });
});

describe("hazard rules", () => {
  it("a confirmed edge blocks both directions", () => {
    const router = buildRouter(g, [hz("6-7-0", "confirmed")], { now: NOW });
    for (const [a, b] of [[6, 7], [7, 6]] as const) {
      const r = router.route(a, b)!;
      expect(r.edges).not.toContain("6-7-0");
      expect(r.len_m).toBeGreaterThan(100);
    }
  });
  it("a route that crosses a confirmed edge is never returned as the avoiding route", () => {
    const hazards = [hz("1-2-0", "confirmed"), hz("1-6-0", "confirmed")];
    const router = buildRouter(g, hazards, { now: NOW });
    expect(router.route(1, 5)).toBeNull();
    // For every pair, whatever comes back avoids every confirmed edge.
    const confirmed = new Set(["6-7-0", "8-9-0", "2-7-0"]);
    const r2 = buildRouter(g, [...confirmed].map((e) => hz(e, "confirmed")), { now: NOW });
    for (const a of g.nodes.keys()) for (const b of g.nodes.keys()) {
      const r = r2.route(a, b);
      if (r) for (const e of r.edges) expect(confirmed.has(e)).toBe(false);
    }
  });
  it("when blocked, the grey fallback is the shortest path with the confirmed edges marked", () => {
    const router = buildRouter(g, [hz("1-2-0", "confirmed"), hz("1-6-0", "confirmed")], { now: NOW });
    const fb = router.shortestIgnoringHazards(1, 5)!;
    expect(fb.nodes[0]).toBe(1);
    expect(fb.nodes.at(-1)).toBe(5);
    expect(fb.len_m).toBe(635);
    expect(fb.hazards.every((h) => h.state === "confirmed")).toBe(true);
    expect(fb.hazards.length).toBe(1);
  });
  it("a reported edge costs 3 times: cost_s is sum(len x p) / 1.2, and walk_time_s ignores the penalty", () => {
    // Penalise both exits of node 1: every route from 1 pays 3x on its first edge.
    const router = buildRouter(g, [hz("1-2-0", "received"), hz("1-6-0", "received")], { now: NOW });
    const r = router.route(1, 5)!;
    const first = r.edges[0] === "1-2-0" ? 100 : 107;
    expect(r.cost_s).toBeCloseTo((r.len_m - first + first * 3) / 1.2, 6);
    expect(r.walk_time_s).toBeCloseTo(r.len_m / 1.2, 6);
  });
  it("a hazard far from the path leaves it unchanged", () => {
    const base = buildRouter(g, [], { now: NOW }).route(1, 20)!;
    const r = buildRouter(g, [hz("14-15-0", "confirmed")], { now: NOW }).route(1, 20)!;
    expect(r.nodes).toEqual(base.nodes);
  });
});

describe("typed result", () => {
  const router = buildRouter(g, [hz("6-7-0", "received", "2026-11-03T10:00:00.000Z")], { now: NOW, hazards_as_of: "2026-11-03T10:05:00.000Z" });
  it("carries path, edges, length, walk time and the hazards on the path with state and age", () => {
    const r = router.route(1, 11)!; // down column 0 passes 1-6, 6-11 only
    expect(r.edges).toEqual(["1-6-0", "6-11-0"]);
    expect(r.hazards).toEqual([]);
    // The avoiding router would detour around the reported edge (314 < 3 x 107), so read the marked shortest path.
    const r2 = buildRouter(g, [hz("1-6-0", "received", "2026-11-03T10:00:00.000Z")], { now: NOW }).shortestIgnoringHazards(1, 6)!;
    expect(r2.hazards).toEqual([{ edge_id: "1-6-0", hazard_type: "blocked", state: "received", received_at: "2026-11-03T10:00:00.000Z", age_s: 600 }]);
  });
  it("is plain data (JSON round-trips) and has a drawable polyline of [lat, lon]", () => {
    const r = router.route(1, 5)!;
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
    expect(r.coords.length).toBe(r.nodes.length);
    expect(r.coords[0]).toEqual([g.nodes.get(1)!.lat, g.nodes.get(1)!.lon]);
  });
  it("passes hazards_as_of through so the screen can print 'reports up to HH:MM'", () => {
    expect(router.hazards_as_of).toBe("2026-11-03T10:05:00.000Z");
  });
  it("from a node to itself is a zero-length route", () => {
    const r = router.route(7, 7)!;
    expect(r.nodes).toEqual([7]);
    expect(r.len_m).toBe(0);
    expect(r.edges).toEqual([]);
  });
  it("an unknown node id throws RouterError", () => {
    expect(() => router.route(999, 1)).toThrow(RouterError);
    expect(() => router.route(1, 999)).toThrow(RouterError);
  });
});

describe("unknown hazard edges are reported, never silently skipped (R12)", () => {
  it("lists them on the router and still routes", () => {
    const router = buildRouter(g, [hz("nope", "confirmed"), hz("1-2-0", "received")], { now: NOW });
    expect(router.unknown_hazards).toEqual(["nope"]);
    expect(router.route(1, 5)).not.toBeNull();
  });
  it("a duplicate edge in the list keeps the strongest state", () => {
    const router = buildRouter(g, [hz("6-7-0", "received"), hz("6-7-0", "confirmed")], { now: NOW });
    expect(router.route(6, 7)!.edges).not.toContain("6-7-0");
  });
});

describe("snapToNode", () => {
  const n7 = g.nodes.get(7)!;
  it("returns the nearest node and how far away it is", () => {
    const s = snapToNode(g, n7.lat + 0.00005, n7.lon + 0.00005);
    expect(s).toMatchObject({ ok: true, node: 7 });
    expect((s as { distance_m: number }).distance_m).toBeLessThan(10);
  });
  it("refuses a point farther than the limit and says so, rather than guessing", () => {
    const s = snapToNode(g, n7.lat + 0.02, n7.lon);
    expect(s.ok).toBe(false);
    if (!s.ok) {
      expect(s.reason).toMatch(/farther than/);
      expect(s.nearest_distance_m).toBeGreaterThan(SNAP_MAX_M);
    }
  });
  it("the limit is explicit and can be set per call", () => {
    expect(SNAP_MAX_M).toBe(150);
    // 0.0004 degrees each way is about 63 m from node 7 and farther from every other node.
    expect(snapToNode(g, n7.lat + 0.0004, n7.lon + 0.0004, 50).ok).toBe(false);
    expect(snapToNode(g, n7.lat + 0.0004, n7.lon + 0.0004, 500)).toMatchObject({ ok: true, node: 7 });
  });
  it("rejects a bad coordinate", () => {
    expect(snapToNode(g, Number.NaN, 90).ok).toBe(false);
  });
  it("ties go to the smaller node id so the answer is stable", () => {
    const mid = { lat: (g.nodes.get(1)!.lat + g.nodes.get(2)!.lat) / 2, lon: (g.nodes.get(1)!.lon + g.nodes.get(2)!.lon) / 2 };
    const s = snapToNode(g, mid.lat, mid.lon);
    expect(s.ok && s.node).toBe(1);
  });
});

describe("nearestFacilities", () => {
  const fac = (id: string, lat: number, lon: number, verified_on: string | null) => ({ id, type: "hospital", name: id, lat, lon, verified_on });
  const list = [fac("far", 23.78, 90.37, "2026-11-03"), fac("near", 23.7701, 90.3661, "2026-11-03"), fac("mid", 23.772, 90.368, "2026-11-03"), fac("unverified", 23.7700, 90.3660, null), fac("mid2", 23.774, 90.369, "2026-11-03")];
  it("gives the three nearest, nearest first, with the distance and verified date", () => {
    const r = nearestFacilities(list, 23.77, 90.366);
    expect(r.map((x) => x.id)).toEqual(["near", "mid", "mid2"]);
    expect(r[0].verified_on).toBe("2026-11-03");
    expect(r[0].distance_m).toBeGreaterThan(0);
  });
  it("leaves out a facility with no verified date (a destination nobody checked is not offered)", () => {
    expect(nearestFacilities(list, 23.77, 90.366, 10).map((x) => x.id)).not.toContain("unverified");
  });
  it("works on the real data/facilities.json", () => {
    const real = JSON.parse(fs.readFileSync(path.join(root, "data/facilities.json"), "utf8")).facilities;
    const r = nearestFacilities(real, 23.769, 90.366);
    expect(r.length).toBe(3);
    expect(r[0].distance_m).toBeLessThanOrEqual(r[1].distance_m);
  });
});

describe("what changed after a sync", () => {
  const a = [hz("1-2-0", "received"), hz("3-4-0", "confirmed")];
  const b = [hz("1-2-0", "confirmed"), hz("5-6-0", "received")];
  it("changedEdgeIds lists edges that appeared, vanished or changed state", () => {
    expect(changedEdgeIds(a, b).sort()).toEqual(["1-2-0", "3-4-0", "5-6-0"]);
    expect(changedEdgeIds(a, a)).toEqual([]);
  });
  it("affectedByChange is true only if the active route uses a changed edge", () => {
    const route = buildRouter(g, [], { now: NOW }).route(1, 5)!;
    expect(affectedByChange(route, ["99-100-0"])).toBe(false);
    expect(affectedByChange(route, [route.edges[0]])).toBe(true);
  });
});

describe("on a real area graph (Old Dhaka, the main demo area)", () => {
  const real = parseGraph(JSON.parse(fs.readFileSync(path.join(root, "public/map/areas/old-dhaka/graph.json"), "utf8")));
  it("routes between two far nodes quickly, and a confirmed edge on that path changes it", () => {
    const ids = [...real.nodes.keys()];
    const from = ids[0];
    const to = ids[ids.length - 1];
    const t = performance.now();
    const router = buildRouter(real, [], { now: NOW });
    const r = router.route(from, to)!;
    const ms = performance.now() - t;
    expect(r).not.toBeNull();
    expect(ms).toBeLessThan(500);
    const r2 = buildRouter(real, [hz(r.edges[Math.floor(r.edges.length / 2)], "confirmed")], { now: NOW }).route(from, to);
    if (r2) expect(r2.edges).not.toContain(r.edges[Math.floor(r.edges.length / 2)]);
  });
});
