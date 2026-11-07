// M-E on the map (owner, 7 Nov 2026): each surge cell outlined in red, a priority signal, with "Surge: N SOS / 10 min".
// Pure; safe in the browser (src/lib/surge.ts reads the database and stays on the server).
import type { Grid } from "./grid";
import { cellPolygon } from "./grid";
import { uiText } from "./strings";

// The rule (src/lib/surge.ts applies it); here so the browser can show it without the server code.
export const SURGE_RULE = { windowMin: 10, baseMin: 60, minCount: 3, pMax: 0.01, floorPer10: 0.2 } as const;
// The rule in words (strings su_rule), from the rule itself.
export const SURGE_RULE_VARS = { min: SURGE_RULE.minCount, window: SURGE_RULE.windowMin, base: SURGE_RULE.baseMin, p: SURGE_RULE.pMax };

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
        geometry: cellPolygon(c),
      }];
    }),
  };
}

// Owner, 7 Nov 2026: a surge is today's signal, so a REPLAY view (or the rain that fell) hides the outlines and says so.
export function surgesOnMap<T>(data: T, floodMode: "live" | "replay" | "observed" | null): { data: T | null; note: { key: string } | null } {
  return floodMode === "replay" || floodMode === "observed" ? { data: null, note: { key: "su_hidden_replay" } } : { data, note: null };
}
