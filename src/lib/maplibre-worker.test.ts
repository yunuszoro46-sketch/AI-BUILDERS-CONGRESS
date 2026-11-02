import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAPLIBRE_WORKER_URL } from "./maplibre-worker";

// maplibre-gl 6 finds its worker with new URL("./maplibre-gl-worker.mjs", import.meta.url). After
// webpack bundling that is not an http URL, so the worker URL is "" and no tile ever loads (found in
// the T04 browser check, 3 Nov 2026). The app serves the worker itself and calls setWorkerUrl.

const root = path.resolve(import.meta.dirname, "../..");
const installed = path.join(root, "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs");
const served = path.join(root, "public", MAPLIBRE_WORKER_URL);

describe("the MapLibre worker the app serves", () => {
  it("is served from /map/, a same-origin path", () => {
    expect(MAPLIBRE_WORKER_URL).toBe("/map/maplibre-gl-worker.mjs");
  });

  it("exists in public/", () => {
    expect(fs.existsSync(served), served).toBe(true);
  });

  it("is byte-identical to the installed maplibre-gl's worker; after an upgrade, copy it again", () => {
    expect(fs.readFileSync(served).equals(fs.readFileSync(installed))).toBe(true);
  });

  // The only dynamic import() in the worker loads a URL the caller passes at runtime
  // (importScriptInWorkers), never a file of its own, so it is not a dependency.
  it("is self-contained: no static import and no import of a literal path, so one static file is enough", () => {
    const src = fs.readFileSync(installed, "utf8");
    expect(src).not.toMatch(/\bfrom\s*["'`][^"'`]+["'`]/);
    expect(src).not.toMatch(/\bimport\s*\(\s*(\/\*[^*]*\*\/\s*)?["'`]/);
  });
});
