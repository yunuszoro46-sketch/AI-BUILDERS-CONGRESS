import graph from "../../../public/map/areas/old-dhaka/graph.json";

// Real edge ids from the default area's graph, for tests that post hazard reports. The gateway refuses an edge_id
// that is not in any area's graph (R12), so test data must use edges that exist.
export const REAL_EDGES: string[] = (graph.edges as { id: string }[]).slice(0, 12).map((e) => e.id);
export const [EDGE_A, EDGE_B, EDGE_C, EDGE_D] = REAL_EDGES;
// The same street with its endpoints swapped: syntactically fine, but not the canonical id.
export function reversed(id: string): string {
  const [a, b, k] = id.split("-");
  return `${b}-${a}-${k}`;
}
