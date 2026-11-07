import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AREAS } from "./areas";
import { buildGrid, CELL_M } from "./grid";
import { cellsGeoJson } from "./grid-export";

// S9a step 0 (owner, 7 Nov 2026): the area's 250 m cells as GeoJSON for the flood-model teammate. The ids must be
// exactly grid.ts's, so the model's per-cell output joins back onto the map without translation.

describe.each(AREAS.map((a) => [a.id, a] as const))("cellsGeoJson(%s)", (_id, area) => {
  const fc = cellsGeoJson(area);
  const grid = buildGrid(area.bbox);

  it("one feature per grid.ts cell, same ids, same order", () => {
    expect(fc.type).toBe("FeatureCollection");
    expect(fc.features.map((f) => f.properties.id)).toEqual(grid.cells.map((c) => c.id));
  });

  it("each cell is a closed, counter-clockwise [lon, lat] polygon of exactly its grid.ts box (RFC 7946)", () => {
    for (const [i, f] of fc.features.entries()) {
      const c = grid.cells[i];
      expect(f.geometry.type).toBe("Polygon");
      expect(f.geometry.coordinates[0]).toEqual([[c.west, c.south], [c.east, c.south], [c.east, c.north], [c.west, c.north], [c.west, c.south]]);
    }
  });

  it("each cell carries its row, column and centre; the centre falls back into the same cell, except where the last row or column overhangs the area box", () => {
    const b = area.bbox;
    for (const f of fc.features) {
      const { id, row, col, centre_lat, centre_lon } = f.properties;
      expect(id).toBe(`r${row}c${col}`);
      const inBox = centre_lat >= b.south && centre_lat <= b.north && centre_lon >= b.west && centre_lon <= b.east;
      if (inBox) expect(grid.cellAt(centre_lat, centre_lon)).toBe(id);
      else expect(row === grid.rows - 1 || col === grid.cols - 1, id).toBe(true);
    }
  });

  it("the committed data/areas/<id>.cells.geojson is exactly this (re-run npm run grid:export if grid.ts changes)", () => {
    const file = path.resolve(import.meta.dirname, `../../data/areas/${area.id}.cells.geojson`);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(JSON.parse(JSON.stringify(fc)));
  });

  it("says which area, the cell size and how ids are made", () => {
    expect(fc.area).toBe(area.id);
    expect(fc.cell_m).toBe(CELL_M);
    expect(fc.id_rule).toMatch(/r<row>c<col>/);
    expect(fc.note).toMatch(/overhang/);
  });
});
