"use client";

import { useEffect, useRef, useState } from "react";
import type { Area } from "@/lib/areas";
import type { FloodBoard, FloodMode } from "@/lib/flood-board";
import { HORIZONS, LEVELS, type Horizon, type Level, type Line } from "@/lib/flood";
import { ASSUMED, impactLine, type ExtentDoc, type ExtentLevel } from "@/lib/flood-map";
import { FLOOD_COLORS, floodFeatures, floodSourceLine } from "@/lib/flood-view";
import type { Grid } from "@/lib/grid";
import { uiText } from "@/lib/strings";

// S9a part 1 (Plan v10; invariant 11): the controls and the key for the flood layers on /ops: latest forecast or the
// saved REPLAY (F1.5: compared with the rain that fell, ERA5), the time (M2: now, +24, +48, +72 h, with Play), the
// source and its time, the river line, how susceptibility was worked out, the HAND water level the forecast points to,
// and the level key. Fetches GET /api/ops/flood only while a flood layer is on; the latest forecast is asked again every
// 30 seconds, so new reports show (the server fetches Open-Meteo at most once an hour). The HAND extents come from the area pack.

const t = (key: string, vars?: Record<string, string | number>) => uiText(key, "en", vars) ?? key;
const say = (l: Line) => t(l.key, l.vars);
const REFRESH_MS = 30_000; // M-E: reports raise cells, so the latest forecast is asked again often (Open-Meteo is fetched at most hourly)
const PLAY_MS = 1500;
type Failure = "forecast_unavailable" | "no_replay" | "load_failed";

// What the map and the impact strip need for the chosen time.
export type FloodView = {
  mode: FloodMode;
  cells: GeoJSON.FeatureCollection;
  cellLevels: Record<string, Level>;
  extent: ExtentLevel;
  extentGeometry: GeoJSON.Geometry | null;
  impact: Line | null; // null until the area's extents have loaded
};

export const stepLabel = (h: Horizon, mode: FloodMode) => (h === 0 ? t(mode === "live" ? "fm_step_now" : "fm_step_start") : t("fm_step", { h }));

export default function FloodPanel({ area, grid, on, now, onView }: { area: Area; grid: Grid; on: boolean; now: number; onView: (v: FloodView | null) => void }) {
  const [mode, setMode] = useState<FloodMode>("live");
  const [h, setH] = useState<Horizon>(24);
  const [playing, setPlaying] = useState(false);
  const [board, setBoard] = useState<FloodBoard | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [extents, setExtents] = useState<ExtentDoc | null>(null);
  const playRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!on) return;
    let live = true;
    setBoard(null);
    setFailure(null);
    const load = async () => {
      const res = await fetch(`/api/ops/flood?area=${area.id}&mode=${mode}`, { cache: "no-store" }).catch(() => null);
      if (!live) return;
      const body = res ? await res.json().catch(() => null) : null;
      if (res?.ok && body) { setBoard(body as FloodBoard); setFailure(null); return; }
      // A failed refresh keeps the copy on screen (its age shows); with no copy, say why.
      const e = body?.error;
      setFailure(e === "forecast_unavailable" || e === "no_replay" ? e : "load_failed");
    };
    void load();
    const timer = mode === "live" ? setInterval(load, REFRESH_MS) : null;
    return () => { live = false; if (timer) clearInterval(timer); };
  }, [on, area.id, mode]);

  // M2: the area's HAND extents, once per area (a static file from `npm run area`).
  useEffect(() => {
    if (!on) return;
    let live = true;
    setExtents(null);
    fetch(`/map/areas/${area.id}/flood-extent.geojson`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live) setExtents(d as ExtentDoc | null); }).catch(() => {});
    return () => { live = false; };
  }, [on, area.id]);

  // Play: one step every PLAY_MS, stopping at +72 h. The map changes at once (no animation), so it is the same with
  // "reduce motion"; Pause stops it.
  useEffect(() => {
    if (!playing) return;
    playRef.current = setInterval(() => {
      setH((x) => {
        const i = HORIZONS.indexOf(x);
        if (i >= HORIZONS.length - 1) { setPlaying(false); return x; }
        return HORIZONS[i + 1];
      });
    }, PLAY_MS);
    return () => { if (playRef.current) clearInterval(playRef.current); };
  }, [playing]);

  useEffect(() => {
    if (!on || !board) { onView(null); return; }
    const level = board.extent[h].level;
    onView({
      mode: board.mode,
      cells: floodFeatures(grid, board, h),
      cellLevels: Object.fromEntries(Object.entries(board.cells).map(([id, c]) => [id, c[h].level])),
      extent: level,
      extentGeometry: level && extents ? extents.features.find((f) => f.properties.level_m === level)?.geometry ?? null : null,
      impact: extents ? impactLine(extents, level, stepLabel(h, board.mode)) : null,
    });
  }, [on, board, grid, h, extents, onView]);

  if (!on) return null;
  const counts = board ? LEVELS.map((l) => Object.values(board.cells).filter((c) => c[h].level === l).length) : null;
  const radio = "flex min-h-11 items-center gap-2 rounded-md border border-line px-3";
  const ext = board?.extent[h];
  return (
    <section className="space-y-2 rounded-md border border-line bg-surface p-3 text-sm" aria-labelledby="flood-h" data-testid="flood-panel" data-mode={mode}>
      <h3 id="flood-h" className="font-semibold">{t("fl_layer")}</h3>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">{t("fl_mode_label")}</legend>
        <label className={radio}><input type="radio" name="flood-mode" checked={mode === "live"} onChange={() => setMode("live")} data-testid="flood-mode-live" />{t("fl_mode_live")}</label>
        <label className={radio}><input type="radio" name="flood-mode" checked={mode !== "live"} onChange={() => setMode("replay")} data-testid="flood-mode-replay" />{t("fl_mode_replay")}</label>
      </fieldset>
      {mode !== "live" && (
        // F1.5: the same map with the forecast issued then, or with the rain that fell (ERA5); both labelled.
        <fieldset className="flex flex-wrap gap-2" data-testid="flood-compare">
          <legend className="mb-1 text-xs font-semibold">{t("fl_compare_label")}</legend>
          <label className={radio}><input type="radio" name="flood-compare" checked={mode === "replay"} onChange={() => setMode("replay")} data-testid="flood-compare-forecast" />{t("fl_compare_forecast")}</label>
          <label className={radio}><input type="radio" name="flood-compare" checked={mode === "observed"} onChange={() => setMode("observed")} data-testid="flood-compare-observed" />{t("fl_compare_observed")}</label>
        </fieldset>
      )}

      <div className="space-y-1" data-testid="flood-time">
        <div className="flex items-center gap-2">
          <label htmlFor="flood-step" className="font-semibold">{t("fm_time_label")}</label>
          <output htmlFor="flood-step" className="font-semibold" data-testid="flood-step-label">{stepLabel(h, mode)}</output>
          <button type="button" className="ml-auto min-h-11 rounded-md border border-line-strong px-3" aria-pressed={playing} onClick={() => { if (!playing && h === HORIZONS[HORIZONS.length - 1]) setH(HORIZONS[0]); setPlaying(!playing); }} data-testid="flood-play">
            {t(playing ? "fm_pause" : "fm_play")}
          </button>
        </div>
        <input id="flood-step" type="range" min={0} max={HORIZONS.length - 1} step={1} value={HORIZONS.indexOf(h)} onChange={(e) => { setPlaying(false); setH(HORIZONS[Number(e.target.value)]); }}
          aria-valuetext={stepLabel(h, mode)} className="h-11 w-full accent-[var(--qs-action)]" data-testid="flood-step" />
        <ol className="flex justify-between text-xs text-ink-muted" aria-hidden="true">
          {HORIZONS.map((x) => <li key={x}>{stepLabel(x, mode)}</li>)}
        </ol>
      </div>

      {board && board.mode !== "live" && <p className="rounded-md border-2 border-current px-2 py-1 font-bold" data-testid="flood-replay-label">{t(board.label.key, board.label.vars)}</p>}
      {board?.mode === "observed" && <p className="text-xs text-ink-muted" data-testid="flood-observed-note">{t("fl_observed_note")}</p>}
      {board && <p data-testid="flood-source">{floodSourceLine(board, now)}</p>}
      {board && (board.river.usable
        ? <p className="text-xs text-ink-muted" data-testid="flood-river">{t("fl_river_cell", { lat: board.river.cell.lat, lon: board.river.cell.lon, note: board.river.note })} {t(board.river.replay_note ? "fl_replay_river" : "fl_river_made_unknown")}</p>
        : <p className="font-medium" data-testid="flood-no-river">{t("fl_no_river", { reason: t(`fl_river_${board.river.reason}`, board.river.reason === "too_small" ? { q: board.river.median } : undefined) })}</p>)}
      {board && <p data-testid="flood-rain">{t(board.mode === "observed" ? "fl_rain_totals_obs" : "fl_rain_totals", { a: Math.round(board.rain[24].total), b: Math.round(board.rain[48].total), c: Math.round(board.rain[72].total) })}</p>}
      {ext && <p data-testid="flood-extent-level">{ext.level ? t("fm_level_line", { level: ext.level, why: ext.reasons.filter((r) => r.key !== "fm_assumed").map(say).join("; ") }) : t("fm_level_none")}</p>}
      {ext && ext.level > 0 && <p className="text-xs text-ink-muted" data-testid="flood-extent-label">{t("fm_extent_label")} {say(ASSUMED)}</p>}
      {board && <p data-testid="flood-sus">{t(board.susceptibility.label.key, board.susceptibility.label.vars)}{board.susceptibility.model_error ? ` ${t("fl_model_rejected", { reason: board.susceptibility.model_error })}` : ""}</p>}
      {failure && !board && <p role="status" className="font-medium" data-testid="flood-failure">{t(failure === "no_replay" ? "fl_no_replay" : failure === "forecast_unavailable" ? "fl_unavailable" : "fl_load_failed")}</p>}
      {failure && board && <p role="status" className="text-xs text-warn-ink">{t("fl_load_failed")}</p>}

      {counts && (
        <ul className="grid grid-cols-2 gap-1" data-testid="flood-key">
          {LEVELS.map((l, i) => (
            <li key={l} className="flex items-center gap-2">
              <span aria-hidden="true" className="h-4 w-6 rounded-sm border border-line" style={{ background: FLOOD_COLORS[l] }} />
              {t(`fl_level_${l}`)}: {counts[i]}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-ink-muted">{t("fl_tap_cell")}</p>
    </section>
  );
}
