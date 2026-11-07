// S9a part 1 item 7: save a real past forecast for the stage demo, so it never depends on today's weather.
//
//   npm run flood:replay -- <area> <issued, ISO UTC> "<event>"
//   e.g. npm run flood:replay -- old-dhaka 2024-05-26T12:00:00Z "Cyclone Remal"
//
// Rain: the GFS forecast as issued at <issued>, rebuilt from Open-Meteo's Previous Runs API: an hour L hours after
// <issued> takes the value from the run made about ceil(L/24) days before that hour (precipitation_previous_dayK), so
// every value comes from a run made at or before <issued> (replayRunDay in src/lib/flood.ts).
// River: GloFAS daily discharge for those days from the Open-Meteo Flood API (its own record, not the forecast issued
// then; the screen says so), and the 50th/75th/90th percentiles of the record from 2010 to the day before <issued>.
// Writes data/replays/<area>-<YYYY-MM-DD>.json. Run once; the file is committed.
import fs from "node:fs";
import path from "node:path";
import { areaById } from "@/lib/areas";
import { parseRiverDaily, percentiles, replayRunDay } from "@/lib/flood";

const [id, issued, event] = process.argv.slice(2);
const area = id ? areaById(id) : undefined;
if (!area || !issued || Number.isNaN(Date.parse(issued)) || !event) {
  console.error('usage: npm run flood:replay -- <area> <issued ISO UTC> "<event>"');
  process.exit(2);
}
const t0 = Date.parse(issued);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const get = async (url: string) => {
  const r = await fetch(url, { headers: { "user-agent": "Rokkha flood replay (scripts/flood-replay.ts)" } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json() as Promise<Record<string, unknown>>;
};

const { lat, lon } = area.center;
const prev = ["precipitation", "precipitation_previous_day1", "precipitation_previous_day2", "precipitation_previous_day3"];
const runs = (await get(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&start_date=${day(t0)}&end_date=${day(t0 + 3 * 86_400_000)}&hourly=${prev.join(",")}&models=gfs_seamless&timezone=UTC`)).hourly as Record<string, (number | null)[] | string[]>;
const times = (runs.time as string[]).map((t) => Date.parse(`${t}Z`));
const hours = Array.from({ length: 72 }, (_, L) => {
  const i = times.indexOf(t0 + L * 3_600_000);
  const v = i < 0 ? null : (runs[prev[replayRunDay(L)]] as (number | null)[])[i];
  return { time: new Date(t0 + L * 3_600_000).toISOString(), mm: v ?? null };
});

let river = null;
if (area.river) {
  const r = area.river;
  const days = parseRiverDaily(await get(`https://flood-api.open-meteo.com/v1/flood?latitude=${r.lat}&longitude=${r.lon}&daily=river_discharge&start_date=${day(t0 - 86_400_000)}&end_date=${day(t0 + 4 * 86_400_000)}`));
  const hist = parseRiverDaily(await get(`https://flood-api.open-meteo.com/v1/flood?latitude=${r.lat}&longitude=${r.lon}&daily=river_discharge&start_date=2010-01-01&end_date=${day(t0 - 86_400_000)}`));
  if (!days || !hist) throw new Error("river: unexpected answer");
  river = { cell: { lat: r.lat, lon: r.lon }, daily: { time: days.dates, river_discharge: days.q }, percentiles: percentiles(hist.q), record: `2010-01-01 to ${day(t0 - 86_400_000)}` };
}

const doc = {
  area: area.id,
  event,
  issued_at: new Date(t0).toISOString(),
  rain: { source: "GFS (gfs_seamless) via the Open-Meteo Previous Runs API", lat, lon, hourly: { time: hours.map((h) => h.time), precipitation: hours.map((h) => h.mm) } },
  river,
  made_by: "scripts/flood-replay.ts",
  fetched_at: new Date().toISOString(),
};
const out = path.resolve("data/replays", `${area.id}-${day(t0)}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(doc, null, 1) + "\n");
const sum = (n: number) => Math.round(hours.slice(0, n).reduce((a, h) => a + (h.mm ?? 0), 0));
console.log(`flood:replay: ${path.relative(process.cwd(), out)}: rain ${sum(24)} / ${sum(48)} / ${sum(72)} mm in 24/48/72 h; missing ${hours.filter((h) => h.mm === null).length} h`);
