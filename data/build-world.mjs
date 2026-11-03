// Builds public/map/world.json, the offline outline for the earthquake map (/quakes).
// Source: Natural Earth 1:50m countries (public domain), via the world-atlas@2.0.2 npm package (ISC, TopoJSON).
// Not a runtime dependency: fetch the package once, run this, commit the output.
//
//   npm pack world-atlas@2.0.2 && tar xzf world-atlas-2.0.2.tgz
//   node data/build-world.mjs package/countries-50m.json public/map/world.json
//
// Decodes TopoJSON arcs by hand (quantized, delta-encoded) so no topojson-client dependency is needed.
import { readFileSync, writeFileSync } from "node:fs";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error("usage: node data/build-world.mjs <countries-50m.json> <out.json>");
  process.exit(1);
}
const topo = JSON.parse(readFileSync(src, "utf8"));
const [sx, sy] = topo.transform.scale;
const [tx, ty] = topo.transform.translate;
// Two decimals is about 1 km: plenty for a country outline at the zooms /quakes uses.
const round = (n) => Math.round(n * 100) / 100;

const arcs = topo.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    return [round(x * sx + tx), round(y * sy + ty)];
  });
});
// A negative index ~i means arc i reversed. Consecutive arcs share an end point, so drop the duplicate.
function ring(indices) {
  const pts = [];
  for (const i of indices) {
    const a = i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
    pts.push(...(pts.length ? a.slice(1) : a));
  }
  // Rounding makes neighbouring points identical; keep one.
  return pts.filter((p, k) => k === 0 || p[0] !== pts[k - 1][0] || p[1] !== pts[k - 1][1]);
}

const features = topo.objects.countries.geometries
  .filter((g) => g.type === "Polygon" || g.type === "MultiPolygon")
  .map((g) => ({
    type: "Feature",
    properties: { name: g.properties?.name ?? "" },
    geometry:
      g.type === "Polygon"
        ? { type: "Polygon", coordinates: g.arcs.map(ring) }
        : { type: "MultiPolygon", coordinates: g.arcs.map((p) => p.map(ring)) },
  }));

writeFileSync(out, JSON.stringify({ type: "FeatureCollection", source: "Natural Earth 1:50m (public domain) via world-atlas@2.0.2, rounded to 0.01 degrees", features }));
console.log(`${features.length} countries -> ${out}`);
