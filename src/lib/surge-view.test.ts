import { describe, expect, it } from "vitest";
import { areaById } from "./areas";
import { buildGrid } from "./grid";
import { surgeFeatures, surgesOnMap } from "./surge-view";
import { uiText } from "./strings";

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

describe("surgesOnMap (owner, 7 Nov): live surges are today's; a REPLAY view hides them and says so", () => {
  const fc = { type: "FeatureCollection" as const, features: [] };
  it("shown on the latest forecast, or with no flood layer", () => {
    expect(surgesOnMap(fc, "live")).toEqual({ data: fc, note: null });
    expect(surgesOnMap(fc, null)).toEqual({ data: fc, note: null });
  });
  it("hidden in REPLAY and in the rain that fell, with a note", () => {
    for (const m of ["replay", "observed"] as const) expect(surgesOnMap(fc, m)).toEqual({ data: null, note: { key: "su_hidden_replay" } });
    expect(uiText("su_hidden_replay", "en")).toBe("Live surges hidden during REPLAY");
  });
});
