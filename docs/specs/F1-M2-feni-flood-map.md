# Rokkha F1 + M2 — Feni flood area and a 7Analytics-style flood map (spec, 7 Nov 2026)

Owner decisions, 7 Nov 2026:
- **Feni is the main FLOOD demo area** (eastern Bangladesh floods, August 2024). **Old Dhaka stays** for urban
  waterlogging and earthquake. **Shyamoli stays in code but leaves the demo.**
- The flood map takes **ideas** from 7Analytics (building-level risk, flood footprints, 72 h outlook), never its
  design, branding or text, and never its precision claims. Every layer says its method and source.

Why Feni (put in DECISIONS): IFRC reports that within 24 h of 20 Aug 2024 low-lying Feni and Noakhali were under
water; a Red Crescent hotline took 10–12 calls a minute, mostly rescue requests; rescue groups in Feni had little
coordination; no boats were pre-stocked. Source:
https://www.ifrc.org/article/season-floods-it-was-terrifying-red-crescent-volunteers-nonetheless-risked-all-save-lives

## 0. How to work

- Read `CLAUDE.md` (invariants 11 and 12), `docs/PLAN-v10.md`, `data/areas/*.json`, `data/build-area.sh`,
  `data/cell-features.py`, `scripts/flood-replay.ts`, `src/lib/flood*.ts`, `src/app/map/MapView.tsx` and
  `src/app/ops/FloodPanel.tsx` first. Reuse; don't rebuild.
- Skills (use the ones installed; say which you used):
  - `tdd` for every behaviour change (risk per building, HAND level choice, stage mapping, replay labels).
  - `source-driven-development` before using any external API or method: Open-Meteo, Copernicus DEM,
    MapLibre `fill-extrusion`, and the HAND method (cite the docs or paper you used in DECISIONS).
  - `frontend-ui-engineering` for the map UI (legend, slider, play, 3D toggle, 1280 and 390 px, keyboard).
  - `diagnosing-bugs` for any regression.
  - `ponytail-review` after part 1; `code-review` since the last pushed commit at the end of part 2.
- **Approved new build-time Python dependencies** (data scripts only, never the app; add to
  `data/requirements.txt`): `rasterio` and `pysheds` (or `richdem` if pysheds won't install), for reading the
  Copernicus DEM and computing HAND. No new npm dependency.
- Commit after each green step; push only when I say "push". Reports under 200 words with try-it steps.

## Part 1 — F1: Feni area (stop and report after this)

1. `data/areas/feni.json`: a box around Feni town and the low-lying land east of it, at most ~3 × 3 km so the
   area tests pass. Check the box on OSM and name what is inside (town centre, river or khal, hospitals,
   schools that served as shelters if mapped). Build with `npm run area -- feni --fetch`; export cells with
   `npm run grid:export -- feni`; run `cell-features.py` for it.
2. **REPLAY:** `npm run flood:replay -- feni <a forecast issued 19 or 20 Aug 2024, ISO UTC> "Eastern Bangladesh
   floods, Aug 2024"`. Report honestly what the rain and river forecasts showed against what happened. Never
   adjust values. If GloFAS has no usable river cell for Feni, say so on screen and run on rain only.
3. Feni in the area switcher, opening as the default flood area; Old Dhaka still selectable.
4. Seed: `seed-demo.mjs --area feni` adds 10–12 SIMULATED reports in real Feni places (Bangla, English,
   Banglish; water rising, people on roofs, an elderly person who can't move; one building with several
   reports and a people-count conflict).
5. DECISIONS and TASKS updated. `npm run check` green.

## Part 2 — M2: the flood map

6. **Elevation:** download the Copernicus DEM GLO-30 tile(s) covering each area (public, free; record the
   exact source URL and licence in DECISIONS). Commit only a small clipped GeoTIFF or derived files per area.
7. **HAND ("height above nearest drainage")** per area from the DEM and the OSM river/khal network: compute it
   in a data script, then export **"likely flooded" polygons for water levels 0.5, 1, 2 and 3 m above the
   channel** as `data/areas/<id>.flood-extent.geojson`. Label everywhere: "Approximate flood extent (HAND,
   30 m elevation). Drains and embankments are not modelled."
8. **Linking levels to the forecast:** map the river forecast's percentile to a HAND level with a simple,
   written, tested table (for example p75 → 0.5 m, p90 → 1 m, p95 → 2 m, p99 → 3 m), shown on screen as
   "assumed". Heavy rain alone raises the level one step. In K2 "What if?", the coordinator picks the level
   directly. Never show depth in metres for a building.
9. **Building-level risk:** each OSM building gets the risk of its cell, raised one level if its mean ground
   height is in the lowest quarter of the area and inside the current flood extent. Shown as building colour
   with a legend. It is a mapped-building count, never people (invariant 12).
10. **Map layers on `/ops`:** flood extent (blue, by level), building risk (colour), forecast risk cells (existing),
    reports, incidents, missions, landmarks. Each in the legend with its source and method. Layer toggles.
11. **Time slider with Play:** now → +24 h → +48 h → +72 h; the extent, building colours and cell risk change
    together; Play steps through them (no animation when the user prefers reduced motion). The source line
    shows the forecast's issue time, and REPLAY with its date when replaying.
12. **3D buildings:** MapLibre `fill-extrusion`, height from OSM `building:levels` × 3 m where mapped, otherwise
    a labelled default; colour by building risk; a 2D/3D toggle; pitch only in 3D. Check performance at 390 px
    and turn 3D off by default on small screens if it drops below a smooth frame rate.
13. **Impact strip** above the map: "N buildings in likely flood extent · N hospitals · N km of roads" for the
    selected time and level. Counts only (invariant 12).

## Checks

- `npm run check` green; unit tests for the stage table, building risk rule, extent selection by level, replay label.
- Production build in the browser at 1280 and 390 px: Feni REPLAY, slider and Play, 3D toggle, legend, impact
  strip, switch to Old Dhaka and back; no sideways scroll; keyboard reachable.
- Screenshots of Feni at +0 h and +48 h in 2D and 3D for my review.

## Non-goals

Claimed depth in metres, claims-trained or insurance-grade precision, satellite flood detection (roadmap),
new npm dependencies, changing the S9a risk formula beyond the building rule above.
