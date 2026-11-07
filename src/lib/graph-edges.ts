// Server-side list of the edges in every area's graph (public/map/areas/<id>/graph.json; S8a), used to refuse a
// hazard report for a street that is in none of them (R12). Edge ids are OSM node ids, so they never collide.
// Node only: it reads the files. The phone's validateReport checks the shape of an edge_id; only the gateway knows
// which edges exist.
//
// Fails closed: if the graph cannot be read or is not a valid graph, isKnownEdge() throws GraphUnavailable and
// the route answers 503, so the phone keeps the report and retries. It never accepts an edge it could not check.

import fs from "node:fs";
import path from "node:path";
import { AREAS } from "./areas";
import { parseGraph } from "./graph";

export class GraphUnavailable extends Error {
  readonly code = "QS_GRAPH";
  constructor() {
    super("an area graph cannot be loaded");
    this.name = "GraphUnavailable";
  }
}

// Keyed on each file's path, modification time and size, so `npm run area` while the gateway is up needs no restart.
let cache: { key: string; edges: Set<string> } | null = null;

// GRAPH_PATH (one file) is for tests and unusual installs; the default is every area's graph under the working directory.
function graphPaths(): string[] {
  if (process.env.GRAPH_PATH) return [path.resolve(process.env.GRAPH_PATH)];
  return AREAS.map((a) => path.join(process.cwd(), "public/map/areas", a.id, "graph.json"));
}

export function resetGraphCache(): void {
  cache = null;
}

// Fails closed if any area's graph cannot be read: a street could not be checked.
function load(): Set<string> {
  const files = graphPaths();
  try {
    const key = files.map((file) => { const st = fs.statSync(file); return `${file}|${st.mtimeMs}|${st.size}`; }).join(";");
    if (cache && cache.key === key) return cache.edges;
    const edges = new Set<string>();
    for (const file of files) for (const e of parseGraph(JSON.parse(fs.readFileSync(file, "utf8"))).edges) edges.add(e.id);
    cache = { key, edges };
    return cache.edges;
  } catch {
    cache = null; // never keep serving an older copy once the file can no longer be read
    throw new GraphUnavailable();
  }
}

export function isKnownEdge(edgeId: string): boolean {
  return load().has(edgeId);
}

// For /api/ready: throws GraphUnavailable if the graph cannot be used.
export function assertGraphReady(): void {
  if (load().size === 0) throw new GraphUnavailable();
}
