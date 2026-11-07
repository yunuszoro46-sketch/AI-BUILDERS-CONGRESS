# QuakeShield S9a — Flood forecast, risk map and early warning (spec, 7 Nov 2026)

Start only after S8b is done and confirmed. At the end of S9a, stop. Do not start S9b (the language model).

## 0. Why

The Climate Shield challenge asks for "climate risk prediction and disaster early warning: forecasting + geospatial
ML + alerts". QuakeShield is strong on response and has no prediction. S9a adds the two steps before the rescue loop:

**Predict → Warn → Respond.** Flood is the lead climate hazard (Old Dhaka on the Buriganga: monsoon waterlogging
and river flooding). Earthquake stays as the second hazard. Nobody can forecast earthquakes; S9a doesn't try.

## 0b. How to work

- Read `CLAUDE.md`, `docs/TASKS.md`, `src/lib/quakes.ts` (the pattern for a server-side external feed with a kept
  last copy and its age), `src/lib/grid.ts`, `src/lib/areas.ts`, `src/lib/board.ts`, and the `/ops` and `/report`
  pages before changing anything.
- `tdd` for every behaviour change; `diagnosing-bugs` for regressions; `code-review` since the S8b commit at the end.
- Write the spec to `docs/specs/S9a-flood.md`, commit it on its own, then build. Commit locally; push only when I
  say "push". No new dependency unless essential; justify it in one sentence first.

## 1. Rules (add to CLAUDE.md as invariant 11 after I approve the wording)

- Every forecast shows its **source and the time it was made**. Without a connection, the last copy and its age
  are shown; no connection never means "no flood risk".
- **"Low risk" never means safe.** The legend always says: "Low forecast risk does not mean no flooding."
- A forecast or model **suggests**; only a signed-in coordinator **issues a warning** (invariant 9).
- Risk values are computed, never written by the language model. Every level comes with its reasons.
- Replayed (historical) forecasts are labelled REPLAY with their original date.

## 2. Build order

### Part 1: the forecast and the risk map (stop and show me after this)

0. **Grid export for the model teammate:** `npm run grid:export -- <area>` writes the area's 250 m cells (id,
   polygon, centre) as GeoJSON to `data/areas/<id>.cells.geojson`, using exactly the cell ids of `grid.ts`. Do this
   first and commit it, so the teammate can start.
1. **Rain forecast:** a server-side module fetches hourly precipitation for the area's centre for the next 72 h
   from the Open-Meteo forecast API (GFS model; free, no key). Cached; refreshed at most every hour; the last copy
   is kept with its age, like `quakes.ts`. Totals for the next 24, 48 and 72 h.
2. **River forecast:** the same module fetches daily river discharge from the Open-Meteo Flood API (GloFAS) for a
   point on the Buriganga inside or next to the area, plus enough history to compute its 50th, 75th and 90th
   percentiles. If GloFAS has no usable river cell there, say so on screen and run on rain only. Never fake it.
3. **Susceptibility per cell:** read `data/areas/<id>.flood-model.json` if it exists (from the teammate, format in
   section 4). Until then use a **baseline**: a transparent rule from what the area pack already has (distance to the
   river, building density, road density), labelled "Baseline (rules). Model pending." Same interface for both, so
   the model is a drop-in swap.
4. **Risk per cell** for 24, 48 and 72 h: susceptibility combined with the rain and river forecasts, as one of
   Low / Moderate / High / Very high. Deterministic and versioned. Each cell keeps its top 3 reasons in plain words
   ("90 mm rain in 24 h", "river flow above its 90th percentile", "150 m from the river", "low ground").
5. **Reports raise risk:** flood hazard reports and reports that mention water in a cell in the last 6 h raise that
   cell one level, with the reason "3 reports of water in this cell (unverified)". Never lowered by reports.
6. **On the map:** a new layer "Flood risk (forecast)" with its own legend and toggle, separate from the report
   grid. A time switch: next 24 h / 48 h / 72 h. The source line: "GFS + GloFAS via Open-Meteo, made 06:00 ·
   updated 12 min ago". Clicking a cell shows its level and reasons.
7. **Demo replay:** a saved snapshot of a real past heavy-rain forecast for the area, selectable on `/ops`,
   labelled "REPLAY: forecast of <date>", so the stage demo doesn't depend on today's weather.

### Part 2: the warning and pre-positioning

8. **Warning suggestion:** when cells reach High or Very high, "Do this next" shows a card: "High flood risk in
   6 cells tonight (reasons). Suggest a warning." One button opens the warning form.
9. **Warning issued by a coordinator:** the form shows the cells, a Bangla + English message from a template, and
   the forecast source and time. Issuing it records who issued it and when (history). It can be withdrawn.
10. **Citizens see the warning on `/report`:** a banner for the area (and stronger if the phone's shared location
    is inside a warned cell): "Flood warning for Old Dhaka riverfront tonight, issued by <organisation> at 18:10,
    based on the forecast of 06:00. Move people and valuables to upper floors. Avoid riverbank lanes. If you are
    trapped, press SOS." Bangla first. No "safe", no promise that anyone will come.
11. **Pre-positioning suggestion:** on the same card, "Nearest free team: <team>, 900 m. Consider positioning it
    near <landmark> before <time>." A suggestion only; no new mission state.
12. **Backtest panel:** if the teammate's file `data/areas/<id>.backtest.json` exists, `/ops` shows "Backtest:
    <date>: the model flagged N of M cells that flooded", with a link to the method. Otherwise nothing.

## 3. Tests and checks

- Unit tests: totals from hourly rain; percentiles; risk levels from fixed inputs (table-driven); report boost;
  offline last copy and age; REPLAY label; baseline vs model file; warning issue and withdraw with actor checks; a
  field responder and an anonymous citizen cannot issue warnings.
- Browser (production build, 1280 and 390 px): risk layer and legend, time switch, a cell's reasons, the REPLAY
  scenario, a warning issued on `/ops` appearing on `/report` within ~10 s, withdraw removes it.
- `npm run check` green. Don't claim anything passed that wasn't run.

## 4. The model file the teammate delivers (`data/areas/<id>.flood-model.json`)

```json
{
  "area": "old-dhaka",
  "model": "logistic-regression",
  "version": "2026-11-xx",
  "features": ["elev_m", "slope_deg", "dist_river_m", "building_density", "road_density", "flow_acc_log"],
  "scaler": { "mean": [...], "std": [...] },
  "coef": [...],
  "intercept": 0.0,
  "cells": { "<cell_id>": { "elev_m": 4.1, "slope_deg": 0.6, "dist_river_m": 150, "building_density": 0.62,
                            "road_density": 0.31, "flow_acc_log": 3.2 } },
  "metrics": { "cv": "spatial block, 5 folds", "auc": 0.0, "n_positive": 0, "n_negative": 0 },
  "sources": ["Copernicus DEM GLO-30 via Microsoft Planetary Computer", "OpenStreetMap", "labels: see labels.csv"]
}
```

The app computes susceptibility per cell from `cells`, `scaler`, `coef` and `intercept`, and shows the top
contributing features as reasons. No Python in the app.

## 5. Non-goals

Training models in the app, cyclone, SMS or cell broadcast (roadmap), earthquake forecasting, the language model
(S9b), new auth or database architecture.

## 6. Report

Short: what changed, what was tested, what is left, exact try-it steps. Under 300 words per part.

**Success: a judge sees rain and river forecasts turn into a risk map, a coordinator issues a warning, a citizen
receives it, and when someone is trapped anyway, the rescue loop takes over. From forecast to found.**
