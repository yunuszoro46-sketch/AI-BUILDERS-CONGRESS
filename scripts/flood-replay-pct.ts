// M2: recompute a saved REPLAY's river percentiles (now p50, p75, p90, p95, p99) from GloFAS's record from 2010 to the
// day before the issue time, the same call scripts/flood-replay.ts makes. Only river.percentiles is written.
//   node ... scripts/flood-replay-pct.ts data/replays/<area>-<date>.json
import fs from "node:fs";
import { parseRiverDaily, percentiles } from "@/lib/flood";

const file = process.argv[2];
const doc = JSON.parse(fs.readFileSync(file, "utf8"));
if (!doc.river) { console.log(`${file}: no river; nothing to do`); process.exit(0); }
const end = new Date(Date.parse(doc.issued_at) - 86_400_000).toISOString().slice(0, 10);
const { lat, lon } = doc.river.cell;
const res = await fetch(`https://flood-api.open-meteo.com/v1/flood?latitude=${lat}&longitude=${lon}&daily=river_discharge&start_date=2010-01-01&end_date=${end}`, { headers: { "user-agent": "Rokkha replay percentiles" } });
const d = parseRiverDaily(await res.json());
const p = d && percentiles(d.q);
if (!p) throw new Error("river record: unexpected answer");
const before = doc.river.percentiles;
doc.river.percentiles = p;
fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
console.log(`${file}: percentiles ${JSON.stringify(before)} -> ${JSON.stringify(p)}`);
