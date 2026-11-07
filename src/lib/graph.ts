// The routing graph format (T09). Pure; no I/O.
//
// Owns: the shape of an area graph (public/map/areas/<id>/graph.json), the edge id rule, and a strict parser.
// Must not: route (that is router.ts, T10) or know about hazards.
// Edge ids are undirected: "min(u,v)-max(u,v)-key", so a hazard on a street applies to both directions.

export class GraphError extends Error {
  constructor(msg: string) {
    super(`graph: ${msg}`);
    this.name = "GraphError";
  }
}

export type GraphNode = { id: number; lat: number; lon: number };
export type GraphEdge = {
  id: string;
  u: number; // always the smaller node id
  v: number; // always the larger node id
  len_m: number;
  geom?: [number, number][]; // [lat, lon] points from u to v, only when the street is not straight
};
export type Graph = {
  nodes: Map<number, GraphNode>;
  edges: GraphEdge[];
  area?: string;
  osm_extract_timestamp?: string;
  built_at?: string;
};

export function edgeId(a: number, b: number, key: number): string {
  return `${Math.min(a, b)}-${Math.max(a, b)}-${key}`;
}

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function parseGraph(input: unknown): Graph {
  if (!input || typeof input !== "object") throw new GraphError("not an object");
  const g = input as Record<string, unknown>;
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges)) throw new GraphError("nodes and edges must be arrays");

  const nodes = new Map<number, GraphNode>();
  for (const n of g.nodes) {
    if (!Array.isArray(n) || n.length !== 3) throw new GraphError("a node must be [id, lat, lon]");
    const [id, lat, lon] = n;
    if (!Number.isInteger(id) || !finite(lat) || !finite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180)
      throw new GraphError(`bad node ${JSON.stringify(n)}`);
    if (nodes.has(id)) throw new GraphError(`duplicate node ${id}`);
    nodes.set(id, { id, lat, lon });
  }

  const seen = new Set<string>();
  const edges: GraphEdge[] = [];
  for (const e of g.edges) {
    if (!e || typeof e !== "object") throw new GraphError("bad edge");
    const { id, u, v, len_m, geom } = e as Record<string, unknown>;
    if (typeof id !== "string" || !Number.isInteger(u) || !Number.isInteger(v)) throw new GraphError(`bad edge ${JSON.stringify(e)}`);
    const a = u as number;
    const b = v as number;
    if (a >= b) throw new GraphError(`edge ${id}: u must be smaller than v`);
    if (!nodes.has(a) || !nodes.has(b)) throw new GraphError(`edge ${id}: unknown node`);
    if (!new RegExp(`^${a}-${b}-\\d+$`).test(id)) throw new GraphError(`edge id ${id} is not min-max-key`);
    if (!finite(len_m) || len_m <= 0) throw new GraphError(`edge ${id}: len_m must be a positive number`);
    if (seen.has(id)) throw new GraphError(`duplicate edge ${id}`);
    seen.add(id);
    let line: [number, number][] | undefined;
    if (geom !== undefined) {
      if (!Array.isArray(geom) || geom.some((p) => !Array.isArray(p) || p.length !== 2 || !finite(p[0]) || !finite(p[1])))
        throw new GraphError(`edge ${id}: bad geom`);
      line = geom as [number, number][];
    }
    edges.push({ id, u: a, v: b, len_m, ...(line ? { geom: line } : {}) });
  }
  return {
    nodes,
    edges,
    area: typeof g.area === "string" ? g.area : undefined,
    osm_extract_timestamp: typeof g.osm_extract_timestamp === "string" ? g.osm_extract_timestamp : undefined,
    built_at: typeof g.built_at === "string" ? g.built_at : undefined,
  };
}
