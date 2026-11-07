// npm run grid:export -- <area>: writes data/areas/<id>.cells.geojson (S9a step 0). See src/lib/grid-export.ts.
import fs from "node:fs";
import path from "node:path";
import { AREAS } from "@/lib/areas";
import { cellsGeoJson } from "@/lib/grid-export";

const id = process.argv[2];
const area = AREAS.find((a) => a.id === id);
if (!area) {
  console.error(`grid:export: give an area id: ${AREAS.map((a) => a.id).join(", ")}`);
  process.exit(1);
}
const out = path.resolve("data/areas", `${area.id}.cells.geojson`);
const fc = cellsGeoJson(area);
fs.writeFileSync(out, JSON.stringify(fc) + "\n");
console.log(`grid:export: ${fc.features.length} cells -> ${path.relative(process.cwd(), out)}`);
