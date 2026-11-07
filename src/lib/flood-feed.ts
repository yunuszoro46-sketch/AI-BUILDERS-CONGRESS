// S9a part 1 items 1-2 (Plan v10): the gateway's copy of the Open-Meteo forecasts for an area. Server side only.
//
// Owns: fetching hourly rain (GFS) for the area's centre and daily river discharge (GloFAS) for the area's river cell,
// the river's record since 2010 for its percentiles, and keeping the last good copy of each with its time (like
// quake-feed.ts). Rain and river forecast: at most once an hour; the record: once a day. One shared request at a time.
// Must not: throw, or turn a failed fetch into "no rain" (invariant 11: the last copy is shown stale, or nothing).
// A river cell whose median flow is under RIVER_MIN_P50 does not carry the river: it is not used, and the screen says so.

import type { Area } from "./areas";
import { errorCode } from "./http";
import { parseRainHourly, parseRiverDaily, percentiles, type Percentiles, type RainHourly, type RiverDaily } from "./flood";

export const RIVER_MIN_P50 = 50; // m³/s
const HOUR = 3_600_000;

export type RainCopy = { hourly: RainHourly; made_at: string | null; fetched_at: string; stale: boolean };
export type RiverState =
  | { usable: true; cell: { lat: number; lon: number }; note: string; daily: RiverDaily; pct: Percentiles; fetched_at: string; stale: boolean }
  | { usable: false; reason: "no_cell" | "unreachable" }
  | { usable: false; reason: "too_small"; median: number };
export type FloodFeedResult = { rain: RainCopy | null; river: RiverState };

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Options = { fetchImpl?: Fetch; now?: () => Date; timeoutMs?: number };

// One kept copy: asks at most every `everyMs`, shares one request, remembers the last good value and whether the
// latest attempt failed.
function keepLast<T>(load: () => Promise<T>, everyMs: number, now: () => Date, label: string) {
  let last: { value: T; at: string } | null = null;
  let tried: number | null = null;
  let failed = false;
  let inFlight: Promise<void> | null = null;
  return async () => {
    const t = now().getTime();
    if (!inFlight && (tried === null || t - tried >= everyMs)) {
      tried = t;
      inFlight = load()
        .then((value) => { last = { value, at: now().toISOString() }; failed = false; })
        .catch((err) => { failed = true; console.error(`[rokkha] flood ${label} ${errorCode(err)}`); })
        .finally(() => { inFlight = null; });
    }
    if (inFlight) await inFlight;
    return last ? { ...(last as { value: T; at: string }), stale: failed } : null;
  };
}

export function createFloodFeed(options: Options = {}) {
  const fetchImpl: Fetch = options.fetchImpl ?? ((u, i) => fetch(u, i));
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? 8000;
  const getJson = async (url: string) => {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return res.json() as Promise<unknown>;
  };
  const perArea = new Map<string, ReturnType<typeof forArea>>();

  function forArea(area: Area) {
    const { lat, lon } = area.center;
    const rain = keepLast(async () => {
      const hourly = parseRainHourly(await getJson(`https://api.open-meteo.com/v1/gfs?latitude=${lat}&longitude=${lon}&hourly=precipitation&forecast_days=4&timezone=UTC`));
      if (!hourly) throw new Error("BAD_RAIN");
      const m = await getJson("https://api.open-meteo.com/data/ncep_gfs025/static/meta.json").catch(() => null);
      const s = m && typeof m === "object" ? (m as Record<string, unknown>).last_run_initialisation_time : null;
      return { hourly, made_at: typeof s === "number" && Number.isFinite(s) ? new Date(s * 1000).toISOString() : null };
    }, HOUR, now, "rain");
    const r = area.river;
    const forecast = r && keepLast(async () => {
      const d = parseRiverDaily(await getJson(`https://flood-api.open-meteo.com/v1/flood?latitude=${r.lat}&longitude=${r.lon}&daily=river_discharge&past_days=1&forecast_days=5`));
      if (!d) throw new Error("BAD_RIVER");
      return d;
    }, HOUR, now, "river");
    const record = r && keepLast(async () => {
      const yesterday = new Date(now().getTime() - 86_400_000).toISOString().slice(0, 10);
      const d = parseRiverDaily(await getJson(`https://flood-api.open-meteo.com/v1/flood?latitude=${r.lat}&longitude=${r.lon}&daily=river_discharge&start_date=2010-01-01&end_date=${yesterday}`));
      const p = d && percentiles(d.q);
      if (!p) throw new Error("BAD_RIVER_RECORD");
      return p;
    }, 24 * HOUR, now, "river record");
    return { rain, forecast, record };
  }

  return {
    async get(area: Area): Promise<FloodFeedResult> {
      try {
        let a = perArea.get(area.id);
        if (!a) perArea.set(area.id, (a = forArea(area)));
        const [rain, forecast, record] = await Promise.all([a.rain(), a.forecast?.() ?? null, a.record?.() ?? null]);
        const rainCopy = rain ? { ...rain.value, fetched_at: rain.at, stale: rain.stale } : null;
        let river: RiverState;
        if (!area.river) river = { usable: false, reason: "no_cell" };
        else if (!forecast || !record) river = { usable: false, reason: "unreachable" };
        else if (record.value.p50 < RIVER_MIN_P50) river = { usable: false, reason: "too_small", median: Math.round(record.value.p50) };
        else river = { usable: true, cell: { lat: area.river.lat, lon: area.river.lon }, note: area.river.note, daily: forecast.value, pct: record.value, fetched_at: forecast.at, stale: forecast.stale || record.stale };
        return { rain: rainCopy, river };
      } catch (err) {
        console.error(`[rokkha] flood feed ${errorCode(err)}`);
        return { rain: null, river: { usable: false, reason: "unreachable" } };
      }
    },
  };
}

let current = createFloodFeed();
export const floodFeed = { get: (area: Area) => current.get(area) };
export function resetFloodFeedForTests(): void {
  current = createFloodFeed();
}
