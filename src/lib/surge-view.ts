// M-E on the map (owner, 7 Nov 2026): each surge cell outlined in red, a priority signal, with "Surge: N SOS / 10 min".
// Pure; safe in the browser (src/lib/surge.ts reads the database and stays on the server).
import type { Grid } from "./grid";
import { uiText } from "./strings";

export function surgeFeatures(grid: Grid, surges: readonly { cell: string; n: number }[]) {
  const byId = new Map(grid.cells.map((c) => [c.id, c]));
  return {
    type: "FeatureCollection" as const,
    features: surges.flatMap((s) => {
      const c = byId.get(s.cell);
      if (!c) return [];
      return [{
        type: "Feature" as const,
        properties: { cell: s.cell, label: uiText("su_label", "en", { n: s.n }) ?? "" },
        geometry: { type: "Polygon" as const, coordinates: [[[c.west, c.south], [c.east, c.south], [c.east, c.north], [c.west, c.north], [c.west, c.south]]] },
      }];
    }),
  };
}
