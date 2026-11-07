import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AREAS } from "./areas";
import { buildGrid } from "./grid";
import { baselineSusceptibility, chooseSusceptibility, modelSusceptibility, type CellFeatures } from "./flood-susceptibility";
import { uiText } from "./strings";

// S9a part 1 item 3: how prone each cell is to flooding, 0 to 1, with reasons. The baseline (transparent rules from the
// area pack) until the teammate's model file exists; the same interface for both, so the model is a drop-in swap.

const feat = (river_m: number | null, buildings: number, road_m: number): CellFeatures => ({ river_m, buildings, road_m });

describe("baseline (rules), labelled 'Baseline (rules). Model pending.'", () => {
  it("is labelled so, on screen", () => {
    const s = baselineSusceptibility({ r0c0: feat(1000, 0, 0) });
    expect(s.kind).toBe("baseline");
    expect(uiText(s.label.key, "en", s.label.vars)).toBe("Baseline (rules). Model pending.");
  });
  it.each([
    ["near the river, dense, many roads", feat(100, 400, 2000), 1],
    ["near the river only", feat(100, 10, 100), 0.5],
    ["400 m from the river, medium density", feat(400, 200, 900), 0.55],
    ["far from the river, dense", feat(1200, 350, 100), 0.3],
    ["no river in the extract", feat(null, 0, 0), 0],
  ])("%s -> %s", (_n, f, p) => expect(baselineSusceptibility({ x: f }).cells.x.p).toBe(p));
  it("reasons, largest contribution first, in plain words with the numbers", () => {
    const r = baselineSusceptibility({ x: feat(120, 420, 1600) }).cells.x.reasons;
    expect(r).toEqual([{ key: "fl_r_river_near", vars: { m: 120 } }, { key: "fl_r_buildings", vars: { n: 420 } }, { key: "fl_r_roads", vars: { m: 1600 } }]);
    expect(uiText("fl_r_river_near", "en", { m: 120 })).toBe("120 m from the river");
    expect(uiText("fl_r_buildings", "en", { n: 420 })).toBe("dense buildings (420 mapped in the cell)");
  });
});

const model = {
  area: "test", model: "logistic-regression", version: "2026-11-20",
  features: ["elev_m", "dist_river_m"], scaler: { mean: [5, 500], std: [1, 250] }, coef: [-1.5, -1], intercept: 0,
  cells: { a: { elev_m: 3, dist_river_m: 100 }, b: { elev_m: 7, dist_river_m: 1000 } },
  metrics: { cv: "spatial block, 5 folds", auc: 0.81, n_positive: 40, n_negative: 60 }, sources: ["x"],
};

describe("the teammate's model file (logistic regression) behind the same interface", () => {
  it("p = sigmoid(intercept + coef · (x - mean) / std); reasons are the features pushing risk up", () => {
    const s = modelSusceptibility(model, ["a", "b"]);
    if ("error" in s) throw new Error(s.error);
    expect(s.kind).toBe("model");
    // a: z = (-2, -1.6) -> 3 + 1.6 = 4.6 -> 0.99
    expect(s.cells.a.p).toBeCloseTo(1 / (1 + Math.exp(-4.6)), 6);
    expect(s.cells.a.reasons).toEqual([{ key: "fl_f_elev_m", vars: { v: 3 } }, { key: "fl_f_dist_river_m", vars: { v: 100 } }]);
    expect(uiText("fl_f_elev_m", "en", { v: 3 })).toBe("low ground (3 m above sea level)");
    expect(s.cells.b.p).toBeLessThan(0.1);
    expect(s.cells.b.reasons).toEqual([]);
    expect(uiText(s.label.key, "en", s.label.vars)).toBe("Model: logistic-regression, version 2026-11-20 (AUC 0.81)");
  });
  it.each([
    ["wrong lengths", { ...model, coef: [1] }],
    ["a zero std", { ...model, scaler: { mean: [5, 500], std: [0, 1] } }],
    ["a cell missing", { ...model, cells: { a: model.cells.a } }],
    ["a feature missing in a cell", { ...model, cells: { ...model.cells, b: { elev_m: 7 } } }],
    ["not an object", "nope"],
  ])("rejects a file with %s", (_n, bad) => expect(modelSusceptibility(bad, ["a", "b"])).toHaveProperty("error"));
  it("a feature without a plain-words name still shows, with its name", () => {
    const m = modelSusceptibility({ ...model, features: ["elev_m", "mystery"], cells: { a: { elev_m: 3, mystery: 100 }, b: { elev_m: 7, mystery: 1000 } } }, ["a"]);
    if ("error" in m) throw new Error(m.error);
    expect(m.cells.a.reasons).toContainEqual({ key: "fl_r_model", vars: { feature: "mystery", value: 100 } });
  });
  it("M2: a file with a probability per cell, a version and a test metric is used as it is, and says so on screen", () => {
    const doc = { area: "feni", model: "gradient-boosting", version: "2026-12-01", metric: { name: "AUC", value: 0.78, on: "held-out events" }, cells: { a: { p: 0.72, reasons: ["elev_m", "flow_acc_log"] }, b: { p: 0.1 } } };
    const m = modelSusceptibility(doc, ["a", "b"]);
    if ("error" in m) throw new Error(m.error);
    expect(m.cells.a).toEqual({ p: 0.72, reasons: [{ key: "fl_f_elev_m_named" }, { key: "fl_f_flow_acc_log_named" }] });
    expect(m.cells.b).toEqual({ p: 0.1, reasons: [{ key: "fl_r_model_p", vars: { p: 0.1 } }] });
    expect(uiText(m.label.key, "en", m.label.vars)).toBe("Model: gradient-boosting, version 2026-12-01 (AUC 0.78 on held-out events)");
    expect(uiText("fl_f_elev_m_named", "en")).toBe("low ground (model)");
    expect(modelSusceptibility({ ...doc, cells: { a: { p: 1.2 }, b: { p: 0.1 } } }, ["a", "b"])).toHaveProperty("error");
    expect(modelSusceptibility({ ...doc, metric: undefined }, ["a", "b"])).toEqual({ error: "metric: a test metric (name and value) is required" });
  });
  it("a rejected model file falls back to the baseline, and says so", () => {
    const r = chooseSusceptibility({ ...model, coef: [1] }, { a: feat(100, 0, 0), b: feat(900, 0, 0) }, ["a", "b"]);
    expect(r.sus.kind).toBe("baseline");
    expect(r.modelError).toMatch(/coef/);
    expect(chooseSusceptibility(undefined, { a: feat(100, 0, 0) }, ["a"])).toMatchObject({ sus: { kind: "baseline" }, modelError: null });
    expect(chooseSusceptibility(model, {}, ["a", "b"]).sus.kind).toBe("model");
  });
});

describe.each(AREAS.map((a) => [a.id, a] as const))("data/areas/%s.cell-features.json (npm run area)", (id, area) => {
  it("has every grid.ts cell, with whole-number facts", () => {
    const doc = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../data/areas/${id}.cell-features.json`), "utf8"));
    expect(Object.keys(doc.cells).sort()).toEqual(buildGrid(area.bbox).cells.map((c) => c.id).sort());
    for (const f of Object.values(doc.cells) as CellFeatures[]) {
      expect(f.river_m === null || Number.isInteger(f.river_m)).toBe(true);
      expect(Number.isInteger(f.buildings) && Number.isInteger(f.road_m)).toBe(true);
    }
  });
});
