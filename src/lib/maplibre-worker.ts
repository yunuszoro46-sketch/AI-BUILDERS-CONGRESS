// Where the app serves MapLibre's web worker. maplibre-gl 6 cannot find its own worker once webpack
// has bundled it (it derives the URL from import.meta.url, which is not http after bundling), so the
// map calls setWorkerUrl with this path. public/map/maplibre-gl-worker.mjs is a byte-for-byte copy of
// node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs; maplibre-worker.test.ts fails if they drift.
export const MAPLIBRE_WORKER_URL = "/map/maplibre-gl-worker.mjs";
