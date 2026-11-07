// F1.5: add the rain that fell to a saved REPLAY, for the "Forecast at the time" vs "Rain that fell" compare on /ops.
//
//   npm run flood:observed -- data/replays/<area>-<YYYY-MM-DD>.json
//
// Rain: ERA5 hourly precipitation (sum of the preceding hour, mm) at the replay's point, for the 72 hours after the
// forecast was issued, from the Open-Meteo Historical Weather API with models=era5
// (https://open-meteo.com/en/docs/historical-weather-api). ERA5 is a reanalysis on a 0.25° (~25 km) grid: an estimate
// of the rain that fell, not a gauge reading and not a forecast. Only the "observed" key is written; the forecast
// values in the file are not touched. "Generated using Copernicus Climate Change Service information."
import fs from "node:fs";

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error("usage: npm run flood:observed -- data/replays/<area>-<date>.json");
  process.exit(2);
}
const doc = JSON.parse(fs.readFileSync(file, "utf8"));
const t0 = Date.parse(doc.issued_at);
const { lat, lon } = doc.rain;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${day(t0)}&end_date=${day(t0 + 3 * 86_400_000)}&hourly=precipitation&models=era5&timezone=UTC`;
const res = await fetch(url, { headers: { "user-agent": "Rokkha flood observed (scripts/flood-observed.ts)" } });
if (!res.ok) throw new Error(`${res.status} ${url}`);
const body = (await res.json()) as { latitude: number; longitude: number; hourly: { time: string[]; precipitation: (number | null)[] } };
const at = body.hourly.time.map((x) => Date.parse(`${x}Z`));
const hours = Array.from({ length: 72 }, (_, L) => {
  const i = at.indexOf(t0 + L * 3_600_000);
  return { time: new Date(t0 + L * 3_600_000).toISOString(), mm: i < 0 ? null : body.hourly.precipitation[i] ?? null };
});
doc.observed = {
  source: "ERA5 reanalysis via the Open-Meteo Historical Weather API (models=era5)",
  cell: { lat: body.latitude, lon: body.longitude },
  note: "ERA5 is a reanalysis on a 25 km grid: an estimate of the rain that fell, not a gauge reading and not a forecast. Generated using Copernicus Climate Change Service information.",
  hourly: { time: hours.map((h) => h.time), precipitation: hours.map((h) => h.mm) },
  fetched_at: new Date().toISOString(),
};
fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
const sum = (n: number) => Math.round(hours.slice(0, n).reduce((a, h) => a + (h.mm ?? 0), 0));
console.log(`flood:observed: ${file}: ERA5 ${sum(24)} / ${sum(48)} / ${sum(72)} mm in 24/48/72 h; missing ${hours.filter((h) => h.mm === null).length} h`);
