// Server-side list of the edges in public/graph.json, used to refuse a hazard report for a street that is
// not in the ward graph (R12). Node only: it reads the file. The phone's validateReport checks the shape of
// an edge_id; only the gateway knows which edges exist.
//
// Fails closed: if the graph cannot be read or is not a valid graph, isKnownEdge() throws GraphUnavailable and
// the route answers 503, so the phone keeps the report and retries. It never accepts an edge it could not check.

import fs from "node:fs";
import path from "node:path";
import { parseGraph } from "./graph";

export class GraphUnavailable extends Error {
  readonly code = "QS_GRAPH";
  constructor() {
    super("the ward graph cannot be loaded");
    this.name = "GraphUnavailable";
  }
}

let cache: { file: string; edges: Set<string> } | null = null;

// GRAPH_PATH is for tests and unusual installs; the default is public/graph.json under the working directory.
function graphPath(): string {
  return path.resolve(process.env.GRAPH_PATH || path.join(process.cwd(), "public/graph.json"));
}

export function resetGraphCache(): void {
  cache = null;
}

function load(): Set<string> {
  const file = graphPath();
  if (cache && cache.file === file) return cache.edges;
  try {
    const graph = parseGraph(JSON.parse(fs.readFileSync(file, "utf8")));
    cache = { file, edges: new Set(graph.edges.map((e) => e.id)) };
    return cache.edges;
  } catch {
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
