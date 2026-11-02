import graph from "../../../public/graph.json";

// Real edge ids from public/graph.json, for tests that post hazard reports. The gateway refuses an edge_id
// that is not in the ward graph (R12), so test data must use edges that exist.
export const REAL_EDGES: string[] = (graph.edges as { id: string }[]).slice(0, 12).map((e) => e.id);
export const [EDGE_A, EDGE_B, EDGE_C, EDGE_D] = REAL_EDGES;
// The same street with its endpoints swapped: syntactically fine, but not the canonical id.
export function reversed(id: string): string {
  const [a, b, k] = id.split("-");
  return `${b}-${a}-${k}`;
}
