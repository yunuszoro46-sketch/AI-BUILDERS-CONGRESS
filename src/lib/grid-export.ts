// S9a step 0 (owner, 7 Nov 2026): an area's 250 m cells as GeoJSON, for the flood-model teammate. Pure.
// Owns: the file format of data/areas/<id>.cells.geojson. The cells and their ids come from grid.ts, never recomputed.

import type { Area } from "./areas";
import { buildGrid, CELL_M } from "./grid";

export type CellFeature = {
  type: "Feature";
  properties: { id: string; row: number; col: number; centre_lat: number; centre_lon: number };
  geometry: { type: "Polygon"; coordinates: [number, number][][] };
};

export function cellsGeoJson(area: Area) {
  const features: CellFeature[] = buildGrid(area.bbox).cells.map((c) => ({
    type: "Feature",
    properties: { id: c.id, row: c.row, col: c.col, centre_lat: (c.south + c.north) / 2, centre_lon: (c.west + c.east) / 2 },
    geometry: { type: "Polygon", coordinates: [[[c.west, c.south], [c.east, c.south], [c.east, c.north], [c.west, c.north], [c.west, c.south]]] },
  }));
  return {
    type: "FeatureCollection" as const,
    area: area.id,
    cell_m: CELL_M,
    id_rule: "r<row>c<col>; row 0 is the southern edge of the area box, col 0 the western edge (src/lib/grid.ts)",
    note: "the last row and column can overhang the area box; the app counts only points inside the box",
    features,
  };
}
