import { describe, expect, it } from "vitest";
import { areaById } from "./areas";
import { buildGrid } from "./grid";
import { surgeFeatures } from "./surge-view";

// M-E on the map: a red outline (a priority signal) around each surge cell, labelled with its count. Pure; browser-safe.
describe("surgeFeatures", () => {
  const grid = buildGrid(areaById("feni")!.bbox);
  it("one outlined cell per surge, with its label; unknown cells are skipped", () => {
    const c = grid.cells[5];
    const fc = surgeFeatures(grid, [{ cell: c.id, n: 4 }, { cell: "r99c99", n: 3 }]);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].properties).toEqual({ cell: c.id, label: "Surge: 4 SOS / 10 min" });
    expect(fc.features[0].geometry.coordinates[0][0]).toEqual([c.west, c.south]);
  });
});
