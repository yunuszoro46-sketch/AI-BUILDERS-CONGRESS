import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { edgeId, GraphError, parseGraph } from "./graph";
import { AREAS, isInsideBbox } from "./areas";

// T09: the routing graph format, the 20-node fixture with hand-computed answers, and the built graph.json.

const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const fixture = read("src/lib/__fixtures__/graph20.json");

describe("edgeId", () => {
  it("is min-max-key, so both directions give one id", () => {
    expect(edgeId(7, 3, 0)).toBe("3-7-0");
    expect(edgeId(3, 7, 0)).toBe("3-7-0");
    expect(edgeId(3, 7, 2)).toBe("3-7-2");
  });
});

describe("parseGraph", () => {
  it("accepts the 20-node fixture: 20 nodes, 31 edges", () => {
    const g = parseGraph(fixture);
    expect(g.nodes.size).toBe(20);
    expect(g.edges.length).toBe(31);
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bad = (mut: (g: Record<string, any>) => void) => {
    const g = structuredClone(fixture);
    mut(g);
    return () => parseGraph(g);
  };
  it("rejects a malformed graph with GraphError", () => {
    expect(bad((g) => (g.edges[0].id = "9-9-9"))).toThrow(GraphError);
    expect(bad((g) => (g.edges[0].v = 999))).toThrow(GraphError);
    expect(bad((g) => (g.edges[0].len_m = 0))).toThrow(GraphError);
    expect(bad((g) => (g.edges[0].len_m = Number.NaN))).toThrow(GraphError);
    expect(bad((g) => g.nodes.push(g.nodes[0]))).toThrow(GraphError);
    expect(bad((g) => g.edges.push(g.edges[0]))).toThrow(GraphError);
    expect(bad((g) => (g.edges[0].u = g.edges[0].v))).toThrow(GraphError);
    expect(() => parseGraph(null)).toThrow(GraphError);
    expect(() => parseGraph({})).toThrow(GraphError);
  });
  it("edge ids in the fixture are canonical", () => {
    for (const e of fixture.edges) expect(e.id).toBe(edgeId(e.u, e.v, 0));
  });
});

// The expected paths were worked out by hand (see the commit message). This does not run Dijkstra
// (that is T10); it proves each stated path is a real walk on the fixture and costs what is written.
describe("graph20 hand-computed paths", () => {
  const g = parseGraph(fixture);
  const byPair = new Map(g.edges.map((e) => [`${e.u}-${e.v}`, e]));
  const lenOf = (a: number, b: number) => byPair.get(`${Math.min(a, b)}-${Math.max(a, b)}`);
  const costOf = (nodes: number[], excluded: string[], penalised: string[]) => {
    let c = 0;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const e = lenOf(nodes[i], nodes[i + 1]);
      expect(e, `edge ${nodes[i]}-${nodes[i + 1]} exists`).toBeDefined();
      expect(excluded).not.toContain(e!.id);
      c += e!.len_m * (penalised.includes(e!.id) ? 3 : 1);
    }
    return c;
  };
  for (const p of fixture.expected_paths) {
    it(p.name, () => {
      if (p.nodes === null) {
        // Boxed in: every edge at the start node is excluded.
        const around = g.edges.filter((e) => e.u === p.from || e.v === p.from).map((e) => e.id).sort();
        expect([...p.excluded].sort()).toEqual(around);
        return;
      }
      expect(p.nodes[0]).toBe(p.from);
      expect(p.nodes[p.nodes.length - 1]).toBe(p.to);
      expect(costOf(p.nodes, p.excluded, p.penalised)).toBe(p.cost_m);
    });
  }
});

// S8a: one graph per area, each checked the same way.
describe.each(AREAS.map((a) => [a.id, a] as const))("public/map/areas/%s/graph.json (built by npm run area)", (id, area) => {
  const file = path.join(root, `public/map/areas/${id}/graph.json`);
  const exists = fs.existsSync(file);
  it("exists", () => expect(exists).toBe(true));
  if (!exists) return;
  const raw = read(`public/map/areas/${id}/graph.json`);
  const g = parseGraph(raw);
  it("counts are sane for the area", () => {
    expect(g.nodes.size).toBeGreaterThan(300);
    expect(g.nodes.size).toBeLessThan(3000);
    expect(g.edges.length).toBeGreaterThan(400);
    expect(g.edges.length).toBeLessThan(6000);
  });
  it("every node is inside the area box", () => {
    for (const [, n] of g.nodes) expect(isInsideBbox(n.lat, n.lon, area.bbox)).toBe(true);
  });
  it("is one connected component (a route can exist between any two nodes)", () => {
    const adj = new Map<number, number[]>();
    for (const e of g.edges) {
      (adj.get(e.u) ?? adj.set(e.u, []).get(e.u)!).push(e.v);
      (adj.get(e.v) ?? adj.set(e.v, []).get(e.v)!).push(e.u);
    }
    const start = g.nodes.keys().next().value as number;
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) for (const m of adj.get(stack.pop()!) ?? []) if (!seen.has(m)) { seen.add(m); stack.push(m); }
    expect(seen.size).toBe(g.nodes.size);
  });
  it("records which area and which OSM extract it came from", () => {
    expect(raw.area).toBe(id);
    expect(raw.osm_extract_timestamp).toBe(read(`public/map/areas/${id}/build.json`).osm_extract_timestamp);
  });
  it("loads and parses in under 1 second", () => {
    const t = performance.now();
    parseGraph(JSON.parse(fs.readFileSync(file, "utf8")));
    expect(performance.now() - t).toBeLessThan(1000);
  });
  it("is small enough to ship to a phone (under 1 MB)", () => {
    expect(fs.statSync(file).size).toBeLessThan(1_000_000);
  });
});
