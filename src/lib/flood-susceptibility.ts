// S9a part 1 item 3 (Plan v10): how prone each 250 m cell is to flooding, 0 to 1, with its reasons. Pure.
//
// Owns: the baseline rule (from data/areas/<id>.cell-features.json, built by `npm run area`) and reading the
// teammate's model file (data/areas/<id>.flood-model.json, spec section 4). Both return the same Susceptibility, so
// the model is a drop-in swap; a model file that fails a check is not used and the reason is shown.
// Baseline rule (baseline-1): river distance up to 0.5 (150 m 0.5, 400 m 0.3, 800 m 0.15), building density up to
// 0.3 (300 mapped buildings 0.3, 150 0.15), road length up to 0.2 (1500 m 0.2, 800 m 0.1); capped at 1. Counts of
// mapped things only (invariant 12).

import type { CellSusceptibility, Line } from "./flood";

export type CellFeatures = { river_m: number | null; buildings: number; road_m: number };
export type Susceptibility = { kind: "baseline" | "model"; version: string; label: Line; cells: Record<string, CellSusceptibility> };

const step = (v: number, steps: [number, number][], higherIsWorse: boolean) => {
  for (const [limit, score] of steps) if (higherIsWorse ? v >= limit : v <= limit) return score;
  return 0;
};

export function baselineSusceptibility(features: Record<string, CellFeatures>): Susceptibility {
  const cells: Record<string, CellSusceptibility> = {};
  for (const [id, f] of Object.entries(features)) {
    const parts: [number, Line][] = [
      [f.river_m === null ? 0 : step(f.river_m, [[150, 0.5], [400, 0.3], [800, 0.15]], false), { key: "fl_r_river_near", vars: { m: f.river_m ?? 0 } }],
      [step(f.buildings, [[300, 0.3], [150, 0.15]], true), { key: "fl_r_buildings", vars: { n: f.buildings } }],
      [step(f.road_m, [[1500, 0.2], [800, 0.1]], true), { key: "fl_r_roads", vars: { m: f.road_m } }],
    ];
    const used = parts.filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]);
    cells[id] = { p: Math.min(1, Math.round(used.reduce((a, [s]) => a + s, 0) * 100) / 100), reasons: used.map(([, l]) => l) };
  }
  return { kind: "baseline", version: "baseline-1", label: { key: "fl_sus_baseline" }, cells };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x));

// The spec's feature names in plain words (strings fl_f_*); any other feature shows with its own name.
const PLAIN = new Set(["elev_m", "slope_deg", "dist_river_m", "building_density", "road_density", "flow_acc_log"]);
const modelReason = (feature: string, value: number): Line =>
  PLAIN.has(feature) ? { key: `fl_f_${feature}`, vars: { v: Math.round(value * 100) / 100 } } : { key: "fl_r_model", vars: { feature, value } };

export function modelSusceptibility(doc: unknown, cellIds: readonly string[]): Susceptibility | { error: string } {
  if (!isRecord(doc)) return { error: "not a JSON object" };
  const { features, scaler, coef, intercept, cells, model, version, metrics } = doc;
  if (!Array.isArray(features) || !features.length || !features.every((f) => typeof f === "string")) return { error: "features: a list of names" };
  const n = features.length;
  if (!isRecord(scaler) || !nums(scaler.mean, n) || !nums(scaler.std, n)) return { error: "scaler: mean and std, one per feature" };
  const mean = scaler.mean as number[], std = scaler.std as number[];
  if (std.some((s) => s <= 0)) return { error: "scaler: every std must be above 0" };
  if (!nums(coef, n)) return { error: "coef: one number per feature" };
  if (typeof intercept !== "number" || !Number.isFinite(intercept)) return { error: "intercept: a number" };
  if (!isRecord(cells)) return { error: "cells: an object keyed by cell id" };
  const out: Record<string, CellSusceptibility> = {};
  for (const id of cellIds) {
    const c = cells[id];
    if (!isRecord(c)) return { error: `cells: no values for cell ${id}` };
    const x = features.map((f) => c[f]);
    if (!nums(x, n)) return { error: `cells.${id}: every feature needs a number` };
    const contrib = (x as number[]).map((v, i) => (coef as number[])[i] * ((v - mean[i]) / std[i]));
    const p = 1 / (1 + Math.exp(-(intercept + contrib.reduce((a, b) => a + b, 0))));
    const reasons = contrib
      .map((k, i) => ({ k, line: modelReason(features[i] as string, (x as number[])[i]) }))
      .filter((r) => r.k > 0).sort((a, b) => b.k - a.k).slice(0, 2).map((r) => r.line);
    out[id] = { p, reasons };
  }
  const auc = isRecord(metrics) && typeof metrics.auc === "number" ? metrics.auc : null;
  return {
    kind: "model", version: String(version ?? "unknown"),
    label: { key: auc === null ? "fl_sus_model" : "fl_sus_model_auc", vars: { model: String(model ?? "model"), version: String(version ?? "unknown"), ...(auc === null ? {} : { auc }) } },
    cells: out,
  };
}

// The model when its file exists and passes the checks, else the baseline; modelError says why a file was not used.
export function chooseSusceptibility(modelDoc: unknown, features: Record<string, CellFeatures>, cellIds: readonly string[]): { sus: Susceptibility; modelError: string | null } {
  if (modelDoc !== undefined) {
    const m = modelSusceptibility(modelDoc, cellIds);
    if (!("error" in m)) return { sus: m, modelError: null };
    return { sus: baselineSusceptibility(features), modelError: m.error };
  }
  return { sus: baselineSusceptibility(features), modelError: null };
}
