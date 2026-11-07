# Decisions

Team lead decisions that change a locked contract, a task's Done-when, or the dependency list. One entry per decision, newest first. The plan (`MASTER-PLAN-v3.md`) and `TASKS.md` are updated in the same commit; this file says who decided and why.

Earlier decisions (state names and events for T02, the Bangla chip text, the receipt shape and state words for T03, the audit-fix batches) were recorded inline in plan section 4 before this file existed.

## 2026-11-07 — Plan v11: flood risk intelligence first; rescue second (owner)

- **Product:** Rokkha's primary product is flood risk intelligence (One Concern + 7Analytics combined). The rescue system (report, coordinate, team, found) stays and is shown last, as "when it floods anyway".
- **Order:** K1 + K2 with Compare, R2 site risk report, S9a-2 warnings, D1 deploy, X1 (the landing page leads with the risk map), S9b reduced, S9c simple or cut, S10, S11. Deadlines unchanged. CLAUDE.md's "read first" list still names Plan v9/v10; changing it needs the owner's approval in the chat.
- **Finding recorded (owner):** the forecasts missed Feni in August 2024, locally and upstream (F1.5, ADR 0006). With the rain that fell (ERA5), the baseline rule says only Moderate, so **the baseline underestimates**. Two models address it: **M-A** (flood susceptibility) trained on the Feni 2024 satellite flood extent, and **M-B** (rain-to-flood) with observed upstream rain as a feature, for example NASA GPM IMERG, which the ML lead is to check (availability, delay, licence). Until then the screen keeps "Baseline (rules). Model pending." and "Low forecast risk does not mean no flooding."

## 2026-11-07 — Owner: surges route and refresh approved; surges hidden in REPLAY

- **Approved by the owner:** `GET /api/ops/surges` (coordinator only, like the other `/api/ops` routes) and the 30 s refresh of the live flood layer.
- **Changed (owner):** live surge outlines are hidden while the map shows REPLAY or the rain that fell, and the page says "Live surges hidden during REPLAY". The surge cards on Do this next stay (they are today's decisions).
- ADR 0006 and 0007 stay "proposed": the owner's message left their status as a placeholder.

## 2026-11-07 — Code review since 91d9c25 (Standards + Spec): fixes and open points

- **Fixed:** the extent label "Approximate flood extent (HAND, 30 m elevation). Drains and embankments are not modelled." is now on screen with every extent (it was only in the data); a tapped building says its level and why (invariant 11); a building's ground height is the mean of the 30 m DEM cells under its outline (spec item 9; it was the centre value); the stage table, the heavy-rain line and the surge rule are shown from their own values, so the words cannot drift from the rule; one `cellPolygon` for every per-cell layer; the surge rule moved to `surge-view.ts` so /ops does not pull server code.
- **Choices recorded:** heavy rain raises the water level one step on top of a river level too, not only "alone" (the spec's words; p95 + heavy rain = 3 m). In "Rain that fell" the river values are GloFAS's own record, as in REPLAY (said on screen), so nothing in that view is a forecast. 3D buildings: at 390 px the map ran at about 145 frames a second on the laptop, so this did not decide it; 3D starts off below 1024 px anyway, and a real phone is unchecked. The time step "now" adds a `0` key to `/api/ops/flood` cells. K2 ("What if?", the coordinator picks the level) does not exist yet; the level picker goes there.
- **Open for the owner:** the new route `GET /api/ops/surges`; the live flood layer refreshing every 30 s; surge outlines also show over a REPLAY view (they are today's signal, like the incident markers); ADR 0006 and 0007 are "proposed".

## 2026-11-07 — M-E: SOS surge detection (engineer's choices)

- **Rule** (`src/lib/surge.ts`, on every card): per 250 m cell, the SOS received (server clock) in the last 10 minutes against that cell's rate in the hour before, as a Poisson mean per 10 minutes, never below 0.2; a surge is 3 or more SOS with P(X ≥ n) < 0.01. Hazard reports do not count. Automatic, so it only flags (invariant 9): it sets no priority and opens nothing.
- **On screen:** "Unusual surge: N SOS in 10 min" first on Do this next, with the cell, what was expected, the rule and one button (open the latest report's incident); on the map a red outline, a priority signal (owner's choice, 7 Nov: red stays priority; the flood cells keep their cyan scale and rise a level with reports of water). New route `GET /api/ops/surges?area=` (coordinators only, reads only).
- **Demo** (owner's choice: the latest forecast, so REPLAY stays untouched by today's reports): `node scripts/seed-demo.mjs --area feni --surge [--seed N]` posts 5 SIMULATED SOS about water from 5 phones in one cell in the low land east of the town. Checked: before, Feni Low 137 / Moderate 7; after, a surge card for cell r8c7 (5 SOS, 0.2 expected) and the cell outlined red and raised to Moderate. The latest forecast is now asked again every 30 s (was 10 min) so new reports show; Open-Meteo is still fetched at most hourly.

## 2026-11-07 — M2: the flood map (engineer's choices; sources)

- **Elevation:** Copernicus DEM GLO-30 (30 m), read from the public cloud-optimised GeoTIFFs at `https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N23_00_E091_00_DEM/…` (and the N22/E090 tiles as needed; no account; https://registry.opendata.aws/copernicus-dem/, https://copernicus-dem-30m.s3.amazonaws.com/readme.html). Licence: free for the general public under the Copernicus DEM licence (https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM). Only the clip per area is committed: `data/areas/<id>.dem.tif` (box + 1.5 km, 86–141 KB).
- **HAND** (Rennó et al. 2008, "HAND, a new terrain descriptor using SRTM-DEM", Remote Sensing of Environment 112: 3469–3481) with pysheds 0.5 (`fill_pits`, `fill_depressions`, `resolve_flats`, `flowdir`, `accumulation`, `compute_hand(fdir, dem, mask)`, from its docstring). Channels: OSM river, canal, stream and drain lines and river areas, plus cells draining over 1 km² (the extract covers only the box). `data/hand.py` (in `npm run area`) writes `data/areas/<id>.flood-extent.geojson` (also served from `public/map/areas/<id>/`) for 0.5 / 1 / 2 / 3 m with counts of mapped buildings, hospitals and km of road, and `public/map/areas/<id>/buildings.geojson`. pysheds 0.5 calls `np.in1d`, removed in numpy 2.4: a one-line shim in `hand.py`, marked `shortcut:`. `rasterio` 1.5.2 and `pysheds` 0.5 added to `data/requirements.txt` (owner-approved, data scripts only).
- **Stage table (assumed, on screen):** the river forecast's percentile of its own record: p75 → 0.5 m, p90 → 1 m, p95 → 2 m, p99 → 3 m above the channel; heavy rain (44 mm or more in 24 h, BMD) raises one step. Percentiles now include p95 and p99; both replays' river percentiles were recomputed from the same GloFAS record (`scripts/flood-replay-pct.ts`; p50–p90 unchanged). Old Dhaka REPLAY: Start none, +24 h 0.5 m, +48 h 2 m, +72 h 3 m. Feni: forecast none at every step; rain that fell 0.5 m from +24 h.
- **Time steps:** Now (Start in a replay), +24, +48, +72 h; "Now" has no rain yet and the river of that day. Play steps every 1.5 s and stops at +72 h; the map changes at once, so reduced motion is the same.
- **Building risk:** its cell's level, one higher when its ground (mean of the DEM cells under its outline; review fix) is in the area's lowest quarter and its HAND is at or below the current water level. Colour on the cell scale; height from `building:levels` × 3 m, else 2 storeys assumed. Loaded only when the layer is on (Old Dhaka's file is 6.4 MB); colours change by feature state, so a step never re-reads the file. 3D is on by default only at 1024 px and wider.
- **Model drop-in:** `data/areas/<id>.flood-model.json` may also be a probability per cell with `version` and `metric` {name, value, on}; it is used when present and valid, else the labelled baseline; the screen shows "Model: <name>, version <v> (<metric>)".
- **Known limit:** HAND at 30 m over flat towns is coarse: in Old Dhaka 0.5 m already holds 6903 of 22786 buildings, because the Buriganga and many drains are channels. It is labelled approximate and never a depth.

## 2026-11-07 — F1.5: the forecast missed Feni (engineer's finding; ADR 0006)

- **Upstream check** (owner's item 1), GFS via the Open-Meteo Previous Runs API (https://open-meteo.com/en/docs/previous-runs-api), runs issued 19 Aug 00/12 UTC and 20 Aug 00/12 UTC 2024, rebuilt without hindsight (`replayRunDay`), unadjusted, 24 / 48 / 72 h:
  - Belonia, on the Muhuri (23.2497 N, 91.4550 E, OSM node 2671615976): 28/35/41, **39/47/51**, 13/20/24, 5/8/12 mm.
  - Sabroom, on the Feni River (23.0031 N, 91.7294 E, OSM node 245711451): 14/20/24, **10/19/22**, 6/15/18, 5/9/11 mm.
  - Santirbazar, upper Muhuri (23.2807 N, 91.6289 E, OSM relation 19973123): 23/28/34, **10/21/22**, 7/17/18, 5/10/14 mm.
  - Feni town, for comparison: 26/40/44, **36/45/47**, 19/25/27, 5/6/10 mm.
  - Not extreme anywhere (the BMD "heavy" line is 44 mm in 24 h; no run reached it). So **no "upstream rain" reason was added**: it would not have fired.
- **What fell** (ERA5, Open-Meteo Historical Weather API, https://open-meteo.com/en/docs/historical-weather-api, daily, Dhaka days 19–23 Aug): Belonia 75/117/36/46/19 (294 mm), Sabroom 46/34/46/38/16 (180 mm), Santirbazar 50/57/36/55/10 (208 mm), Feni 75/39/40/42/16 (212 mm). For the replay window at Feni (`models=era5`, the 25 km cell at 23.0 N 91.5 E): **118 / 182 / 231 mm** in 24 / 48 / 72 h.
- **Compare mode on /ops** (owner's item 2): under REPLAY, "Forecast at the time" vs "Rain that fell (ERA5 reanalysis, not a forecast)", same map and rule (`mode=observed`; `npm run flood:observed -- <replay file>` adds the ERA5 rain to a saved replay without touching its forecast). Feni: forecast every cell Low; rain that fell every cell Moderate. Old Dhaka (Remal): ERA5 126 / 284 / 285 mm. Wording: the owner wrote "observed"; ERA5 is a reanalysis (a model estimate on a 25 km grid), so the screen says "ERA5 reanalysis" and "not a gauge reading".
- **Honest limits:** ERA5 smooths local extremes, so the true local rain may have been higher. The flood in Feni also came down rivers from Tripura; no GloFAS cell near Feni carries them (F1). These are why M-B (a trained rain-to-flood model with upstream rain as a feature) and M2 (HAND extents) exist.

## 2026-11-07 — F1 approved; follow-ups (owner)

- **F1 part 1 approved** by the owner, 7 Nov.
- **`npm run demo:reset`** seeds Old Dhaka and Feni (24 reports, all assessed). For that run only, and only when `AI_MAX_PER_MINUTE` is unset, the assessment cap is 30 a minute (the default 20 left the last four Feni reports unassessed); the server keeps its own setting.
- **Feni teams** (owner chose mapped landmarks): Feni's Fire Service and Civil Defence station and the Red Crescent office are not on OSM (checked 7 Nov; the nearest mapped stations are about 17 km south and 26 km north-west). So "Fire and Rescue Unit Osprey (simulated)" is based at Feni General Hospital and "Red Crescent Boat Team (simulated)" at Feni Government College. Both simulated; no accounts for them yet. Old Dhaka's teams stay in Old Dhaka.
- **`/report`** shows the area holding the citizen's device location once there is one; before that, `DEMO_AREA` (`feni` for the demo; unset or unknown = Old Dhaka). `DEMO_AREA` is read when the app is built (`next.config.ts`), so `/report` stays a static page the service worker keeps (invariant 3).
- The untracked spec copy at the repo root was deleted.

## 2026-11-07 — F1: Feni, the main flood area (owner's decisions; engineer's choices for confirmation)

- **Owner (spec `docs/specs/F1-M2-feni-flood-map.md`, 7 Nov):** Feni is the main flood demo area; Old Dhaka stays for urban waterlogging and earthquake; Shyamoli stays in code but leaves the demo. `rasterio` and `pysheds` (or `richdem`) approved as build-time Python dependencies for data scripts only (part 2). Why Feni: IFRC reports low-lying Feni and Noakhali under water within 24 h of 20 Aug 2024, a Red Crescent hotline taking 10–12 calls a minute, little coordination between rescue groups, no boats pre-stocked (https://www.ifrc.org/article/season-floods-it-was-terrifying-red-crescent-volunteers-nonetheless-risked-all-save-lives; the page refuses automated fetches, so this is the owner's summary).
- **Box** (engineer, from OpenStreetMap via the Overpass API, 7 Nov): W 91.392, S 23.0045, E 91.420, N 23.031 (2.9 × 2.9 km). Inside: the town centre, Feni General Hospital, Feni Diabetic Hospital, Feni Government College, several schools, and low land with ponds, streams and a canal to the east. OSM does not mark which schools were shelters. No OSM river lies inside, so the baseline's river distance is empty for Feni (buildings and roads only); part 2's HAND uses the stream and khal network.
- **River cell** (engineer): no GloFAS cell near Feni carries a large river (Open-Meteo Flood API, https://open-meteo.com/en/docs/flood-api, cells probed 22.90–23.25 N, 91.30–91.70 E). The nearest, 23.025 N 91.425 E (about 2 km east), has a median of about 21–23 m³/s, under the 50 m³/s rule, so live and replay both say "too small to be the river" and run on rain only. The only nearby cell above 50 m³/s is about 10 km south. The replay now applies the same rule as the live feed (it did not before).
- **REPLAY** (engineer): the GFS forecast issued 19 Aug 2024 12:00 UTC (18:00 Dhaka), the last evening run before the water rose, the same issue hour as the Remal replay; rebuilt from the Previous Runs API (https://open-meteo.com/en/docs/previous-runs-api) with runs made by then only. It forecast **36 / 45 / 47 mm** in 24 / 48 / 72 h; the 19 Aug 00 UTC, 20 Aug 00 UTC and 20 Aug 12 UTC runs gave 44, 27 and 10 mm over 72 h, so the choice does not hide a wetter run. What happened: ERA5 (https://open-meteo.com/en/docs/historical-weather-api) has 75 mm on 19 Aug and about 40 mm a day on 20–22 Aug at Feni; GloFAS's stream cell rose from 94 m³/s on 19 Aug to 145 m³/s on 22 Aug (its record's 90th percentile is 71). Every Feni cell is Low in every window: the forecast did not see the flood coming. Values are not adjusted.
- **Switcher** (engineer): `/ops` lists Feni and Old Dhaka and opens on Feni (new browser storage key, so a remembered Old Dhaka does not hide it once); `/report` and the fallback for a point outside every area stay Old Dhaka (`DEFAULT_AREA_ID`). The opening zoom starts over the area itself when it is more than 50 km from Dhaka.
- **Seed** (engineer): `node scripts/seed-demo.mjs --area feni` posts 12 SIMULATED reports on named Feni lanes (Bangla, English, Banglish; water rising, people on roofs, an elderly person who cannot move; four reports on one Munshi Bari Road house disagreeing on the count; two flooded roads). Team bases are still Old Dhaka's fire stations, so "nearest free team" is far from Feni until bases are added.
- **Test changed:** the per-area check "inside Dhaka" became "inside Bangladesh" (Feni is outside Dhaka); the 1–3 km size check is unchanged.

## 2026-11-07 — S9a part 1: flood forecast layer (engineer's choices, for owner confirmation)

- **New route** `GET /api/ops/flood?area=&mode=live|replay`, coordinator only (the forecast is fetched on the server, as the spec says).
- **River cell:** GloFAS via Open-Meteo has no cell inside Old Dhaka's box that carries the Buriganga (under 10 m³/s); `data/areas/old-dhaka.json` pins the cell 23.675 N, 90.375 E (about 380 m³/s in August), labelled on screen. A cell counts as the river only if its median flow since 2010 is at least 50 m³/s; otherwise the screen says so and risk uses rain only.
- **Rule `flood-rules-1`:** rain points from the wettest 24 h in the window (BMD: 23 / 44 / 89 mm), river points for cells within 500 m of the river (75th / 90th percentile), susceptibility points (baseline-1 or the model); no rain and no high river is Low; 2–3 Moderate, 4–5 High, 6+ Very high; reports of water in the cell in the last 6 h raise one level (latest forecast only).
- **REPLAY:** the GFS forecast issued by 26 May 2024 18:00 Dhaka, before Cyclone Remal's rain (184 mm fell in Dhaka on 27 May, ERA5), rebuilt from the Open-Meteo Previous Runs API using only runs made at or before that time. River values for those days are GloFAS's record, said on screen.
- **Decided by:** the engineer, 7 Nov 2026; awaiting the owner's browser check.

## 2026-11-07 — Plan v10: Rokkha, flood first, compressed schedule

- **Decision:** Plan v10 ([docs/PLAN-v10.md](PLAN-v10.md)) supersedes Plan v9 for everything after S8. The product becomes **Rokkha (রক্ষা)**: know the risk, predict (flood, 72 h), warn (a coordinator issues), respond and find (built). Flood leads; earthquake stays as the second hazard and is never forecast.
- **Schedule** (Plan v10 §4): before the preliminary — S8b 7–9 Nov (built), R1 rename 10 Nov, S9a-1 flood forecast per cell 10–13 Nov (with the grid export first, for the model teammate), K1 city risk view 14 Nov, K2 "What if?" 15 Nov, D1 deploy 15–17 Nov, P1 preliminary package 18–20 Nov. Final build — S9a-2 warnings 21–26 Nov, S9c flood-aware access 27 Nov – 2 Dec, M1 trained model and "where water collects" 3–6 Dec, S9b real language model on synthetic data 7–12 Dec, S10 demo scenario 13–17 Dec, S11 proof and freeze 18–20 Dec. Cut order if late: opening animation, earthquake vulnerability index, K2 polish, S9b duplicate merging, M1 flow layer. Never cut: S8b, S9a-1, D1, P1, S9a-2.
- **Schedule compressed** (owner, 7 Nov, later the same day; replaces the schedule above and Plan v10 §4's dates): everything built by Wed 18 Nov — K1 + K2 Wed 11, D1 Wed 11, S9a-2 Thu 12, S9c Fri 13, M1 Sat 14, S9b Sun 15, S10 + X1 Mon 16, S11 Tue 17, buffer Wed 18; P1 19–20 Nov. Deadlines unchanged. The current dates live in the Plan v10 block of `docs/TASKS.md`.
- **Specs:** [S9a-flood](specs/S9a-flood.md), [X1-first-impression](specs/X1-first-impression.md) (X1 has no date in Plan v10 yet).
- **Invariants 11 and 12** are in CLAUDE.md: the owner chose the merged text (Plan v10 §6 plus the S9a spec §1 rules, with the legend line "Low forecast risk does not mean no flooding."), 7 Nov.
- **S8b** approved by the owner, including: a mission stopped before the team set off shows the citizen nothing.
- **Decided by:** owner, in chat, 7 Nov 2026.

## 2026-11-07 — S8b: the citizen sees the team (contract changes)

- **Decision:**
  - `GET /api/status/:id` gains `mission`: for an en_route or on_site mission, the team (SIMULATED), its state, a straight-line distance and estimated minutes (75 m/min), the team's position and the time of its last update. For a completed or aborted mission only the team, the state and the time. Null while the team is not yet on its way. Nothing about other reports or citizens.
  - New citizen route `POST /api/signal/:id` (the report id is the key; only while a team is en route or on site; one stored signal per 10 s) with an append-only `signals` table.
  - New `POST /api/ops/missions/:id/position` (the team or a coordinator; only while en route) with an append-only `team_positions` table, used by the field phone's GPS switch and by the SIMULATED demo walk.
  - W8 was never built, so S8b builds the flash (2 per second), tone and vibration on `/report`.
- **Decided by:** owner, in chat, 7 Nov 2026 (three approvals).

## 2026-11-07 — S8 part 2: field-assessed cells; Bangla landmark names

- **Decision:** a grid cell is "field-assessed" only when a team submitted a field observation (a note with "on site" or with the completion report) or a rescued count there, with that time. A team that is only on site shows "Reports · team on site", not assessed. Landmarks may use OSM's main `name` when it is written in Bangla script, as well as `name:bn`.
- **Decided by:** owner, in chat, 7 Nov 2026.

## 2026-11-07 — S8 part 1: leaving "in response"; team bases

- **Decision:** an incident whose missions are all aborted goes back to the status it had when the team was requested (open or verified), recorded under the coordinator who aborted; a completed mission keeps it in response. Each SIMULATED team has a declared base at a real Old Dhaka fire station (Lalbagh, Kotowali; OSM), used only for the "nearest free team" suggestion; no position is tracked.
- **Why:** the owner's S8 spec ("fix first"; "nearest free SIMULATED team by straight-line distance") without GPS or invented positions.
- **Decided by:** the engineer's reading of the owner's S8 spec (`docs/specs/S8-map-board.md`), 7 Nov 2026. The old table had no way out of in_response except resolved, so this adds a transition (SPEC §2). **Approved by the owner, 7 Nov 2026**, on the condition that the incident returns to the state it had before the missions (open stays open, verified stays verified; tested in `missions.test.ts`). The base stations were chosen from OSM.

## 2026-11-07 — Plan v9 follow-up: both maps kept, invariant 7 amended, dates approved, hosting

- **Decision:**
  1. **Both maps are kept.** Shyamoli is not removed: it becomes `data/areas/shyamoli.json`, the second area that proves any-area. Old Dhaka is the main demo area. Mirpur is dropped. Only text that calls Shyamoli *the* demo area changes.
  2. **Invariant 7 amended** (CLAUDE.md) as drafted, with one change: when the mission ends the line does not just disappear. Completed: "The team marked this rescue as complete." Aborted: "The team's mission was stopped. Your report is still with the coordinators." The 5-minute staleness rule is approved. S8b is unblocked.
  3. **Ticket dates approved** as proposed in the Plan v9 block.
  4. **Hosting:** a free, always-on cloud VM with a persistent disk and HTTPS; the laptop with a Cloudflare Tunnel as the backup. A deploy ticket comes before the 19–20 Nov preliminary package. No paid services.
- **Why:** two areas prove any-area with data already built; a citizen should learn how a mission ended rather than see the line vanish; the preliminary submission needs a working link.
- **Decided by:** owner, in chat, 7 Nov 2026.

## 2026-11-07 — Plan v9: two submissions, Old Dhaka, any-area, S8a/S8b, a "before" layer

- **Decision:**
  1. **Deadlines.** Fri 20 Nov 23:59 BST is the **preliminary** submission: written sections and a working prototype link. **Final** submission Thu 24 Dec 24:00 BST: demo link, repository, a 3–5 minute YouTube video, tool and MCP disclosure, prompt library, data and AI provenance. Congress Day Sat 26 Dec: live 3-minute pitch. The 17 Nov feature freeze is dropped; the new freeze is Sun 20 Dec 18:00.
  2. **Demo area.** Old Dhaka on the Buriganga riverfront (Lalbagh Fort – Chawkbazar – riverfront; about W 90.385, S 23.705, E 90.405, N 23.722, to be checked on OSM) replaces Shyamoli. S10 becomes "Old Dhaka demo scenario". Shyamoli leaves strings, docs and seed data (done in the tickets that touch them: S8a and S10).
  3. **Any area is a feature.** `data/ward.json` becomes `data/areas/<id>.json`, one build command per area, an area switcher on `/ops`, and a second area (Mirpur) to prove it. New ticket **S8a**, done before S8, so S8 is built on Old Dhaka.
  4. **S8 visual goals:** dark ops map; the Buriganga in blue; Bangla + English landmark labels as HTML markers; incidents by priority; teams on the map; a 250 m heat grid of possibly trapped people; lanes coloured by estimated vehicle access (labelled estimate); ghats marked; an opening zoom from Dhaka to the area; an AI "Do this next" list.
  5. **New ticket S8b, "citizen sees the team":** once a mission is en route, `/report` shows the team, distance and ETA (labelled estimates) and a Signal button when the team is near (reusing the W8 flash and tone and the locate request). It needs an amendment to invariant 7; **the amendment text is drafted and awaits owner approval, and S8b does not start until then.**
  6. **S9 adds a "before" layer:** an AI risk estimate per grid cell (density, building age and lane-width proxies; synthetic and labelled), for the Climate Shield challenge's prediction angle.
  7. **New non-code tickets:** business model one-pager, NRB advisor, CloudCamp mentor request, second eval labeller, Bangla for all new citizen strings, AI-use log for the prompt library.
  8. **Fix first in S8:** an incident stays "in response" after all its missions are aborted.
- **Why:** the competition has two submission stages; Old Dhaka is a denser, riskier and more recognisable riverfront area for the demo; proving the system works for any area makes it a product, not a one-area demo.
- **Decided by:** owner, in chat, 7 Nov 2026. Plan v9 block in `docs/TASKS.md`.

## 2026-11-04 — S7.1: "Remove from this phone"; hazard-list store removed

- **Decision:**
  - A citizen can remove a report's copy from their phone, but only after the server has received it (`gateway` or `acknowledged`). `queue.ts` enforces this, not just the screen. A queued or refused report cannot be removed. The server's report, its incident, any acknowledgement and any mission are never touched; the phone has no way to delete server data.
  - The phone's hazard list (IndexedDB store `hazards`, `replaceHazards()`, `hazards()`) is removed; the retired `/api/hazards` pull was already gone in S7. The phone database moves to version 2, which drops only that store and keeps reports and meta.
  - The citizen's "saved" line stays as approved in SPEC §5: "Saved on this phone. It goes to the server when this page is open and you are online." The wording "It will be sent…" was never in the repository and would break invariant 7 ("sent" is banned on screen).
- **Why:** on a shared phone the next person could read earlier reports. Before the server has a report, the phone's copy may be the only one, so it cannot be removed. The hazards store had no reader since S3.
- **Decided by:** owner, in chat, 4 Nov 2026 (S7.1 brief).

## 2026-11-04 — Add the "I'm trapped" signal (W8); no other Sismik extras

- **Decision:** add task W8, an "I'm trapped" button on the emergency screen that flashes the screen and plays a tone while the app is open and saves a report through the existing queue. Felt reports, the 14-day history replay, the location risk profile and custom alerts are not added.
- **Why:** the team lead shared the Sismik screenshots and picked only this feature. It fits the emergency screen (W4). It cannot work on a locked or dead phone, so the screen says so, and its text must not promise that anyone is coming (invariant 7). `state.ts` is untouched.
- **Decided by:** team lead, in chat, 4 Nov 2026.

## 2026-11-03 — Demo ward is Shyamoli

- **Decision:** the demo ward is a 1.5 x 1.7 km box over Shyamoli, Dhaka (west 90.3594, south 23.7614, east 90.3742, north 23.7768), recorded in `data/ward.json`. It is a neighbourhood box, not a City Corporation ward boundary.
- **Why:** chosen from a shortlist of three (Shyamoli, Jigatola/Dhanmondi, Shahbag/Ramna) scored from OpenStreetMap at the desk: Shyamoli had the most hospital-tagged places (40, including Shaheed Suhrawardy Medical College Hospital and Dhaka Shishu Hospital), 13 named open spaces, one fully connected walking network (618 nodes, 851 edges) and the highest share of named roads (66%), which matters for tapping a road to report a hazard.
- **Decided by:** team lead, in chat, 3 Nov 2026.

## 2026-11-03 — Pivot: laptop simulation of the phone app, not real phones

- **Decision:** the project is shown as an interactive simulation at `/demo` (phone frames beside the real dashboard), live and recorded. It runs on the real gateway API and state machine. Map is a real OSM ward served locally. AI is live with recorded fallback, each result labelled which. Real-phone spikes, the Chrome flag, hotspot and PCAPdroid tests, and the service-worker offline pack are roadmap. The local model (T19) is cut from the demo path. Plan §1b has the design and honesty rules.
- **Why:** the team lead does not want to depend on real phones. A simulation can be shown and recorded reliably, and "same logic, simulated radio" is honest where "works offline on a phone" would not be, because that was never tested.
- **Decided by:** team lead, in chat, 3 Nov 2026.

## 2026-11-03 — Tier plan dropped; deadline extended to 20 Nov; product vision folded in

- **Decision:** (1) The tier plan and the 6 Nov stretch gate no longer apply. Everything in plan §1a is built, in the order in `TASKS.md`. (2) The deadline is extended to 20 Nov. The dates in plan §1a are proposed and not final until the team lead confirms them. (3) Exits go into `data/facilities.json` as routing destinations. (4) The SOS carries only name, blood group, age and the location fix; all other victim info stays on the phone (Medical ID). (5) A rescuer can request a "locate" on a report; the phone plays a tone only while the app is open. (6) AI is a primary feature but advisory only. (7) Simulated demo data is built and always labelled SIMULATED.
- **Why:** the team lead's product vision (exit guidance, victim info for rescuers, locating a victim, AI that helps both sides, a worst-case offline mode) is larger than plan items 1-16, and the extended deadline makes it possible. Each part is bounded so the invariants still hold: `state.ts` is not edited, no UI text says "help is coming" or "safe route", AI failure shows "unclassified", only a verifier sets `confirmed` or `cleared`.
- **Decided by:** team lead, in chat, 3 Nov 2026.

## 2026-11-02 — check-sw.mjs must be re-verified on every serwist upgrade

- **Decision:** `scripts/check-sw.mjs` depends on serwist's built output; re-verify it by deleting the `/api` matcher and confirming the check fails whenever serwist is upgraded.
- **Why:** the script identifies the minified handler class by its behaviour (fetches, never touches a cache) and the precache manifest by its quoting style. A new serwist version could change either and make the check pass for the wrong reason.
- **Decided by:** team lead, after review fix 2.

## 2026-11-02 — Dependencies added in T01 are approved

- **Decision:** keep `@types/better-sqlite3` (dev) and the `@types/node` bump from `^20` to `^22` (dev). Both were added in T01 (`7ebfad1`) without the ask that CLAUDE.md requires.
- **Why:** `@types/better-sqlite3` gives `src/lib/db.ts` its types. `@types/node ^22` matches Node 22.23 on the dev machine and is required by vitest 5, which refuses to install against `^20`.
- **Decided by:** team lead, after the T03 review (finding 13).

## 2026-11-02 — T02 Done-when amended to 11 illegal pairs plus unknown inputs

- **Decision:** keep `clear` legal from `gateway` as well as `confirmed` (approved earlier for per-edge Clear, audit fix F-1). `TASKS.md` T02 now reads "every illegal state/event pair (11) plus unknown runtime inputs" instead of "at least 12 illegal transitions". The test comment in `src/lib/state.test.ts` matches.
- **Why:** with `gateway + clear` legal there are exactly 11 illegal pairs, so the old wording could not be met by the transition table alone. Reverting would stop a verifier from dismissing an unconfirmed hazard and break per-edge Clear.
- **Decided by:** team lead, after the T03 review (finding 3).

## 2026-11-03 — Backend first, UI later

- **Decision:** the top priority is a strong, readable backend (Next.js routes and `src/lib` modules) with tests, so no feature breaks. Screens are built later by another part of the team. The backend-first order is written in the "Pivot overrides" block of `docs/TASKS.md`.
- **Why:** the UI team can only work safely on top of modules whose rules are already enforced and tested. Invariants 1 to 9 live in those modules.
- **Decided by:** team lead (chose "Backend-first" from three options).

## 2026-11-03 — fake-indexeddb added as a dev dependency; sync also polls confirmed hazards

- **Decision:** `fake-indexeddb` 6.2.7 (dev only, exact pin) is used to test `src/lib/queue.ts` and `src/lib/sync.ts` in Node. Never shipped to phones. Separately, `sync()` step 2 asks the gateway about reports in state `gateway` **and** `confirmed`, not only `gateway` as the T07 text says.
- **Why:** vitest runs in Node, which has no IndexedDB. A hazard moves `gateway`, `confirmed`, `cleared`, so polling only `gateway` would leave a confirmed hazard stuck on the phone after a verifier clears it.
- **Decided by:** dependency approved by the team lead in chat (3 Nov); the polling reading follows the state machine contract and is for the team lead to confirm.

## 2026-11-03 — Schema version 4 for T17; acknowledged SOS stays polled

- **Decision:** the schema goes to version 4 (not stay at 3) because T17 adds a column (`locate_requested_at`) and a new event word (`locate`) after version 3 had already been committed with T16. Phones' `sync()` also keeps asking the gateway about an **acknowledged SOS**, not only `gateway` and `confirmed` reports.
- **Why:** a version 3 file made at the T16 commit would not be refused but would lack the column, so the refuse-an-old-file rule needs the bump; plan section 1a said "version becomes 3", which was true when written. A responder can ask a phone to make a sound after acknowledging it, so the phone must keep reading its status.
- **Decided by:** me, as a consequence of the approved contract; for the team lead to confirm. Teammates with a local `gateway.db` from the T16 commit must move it aside (the gateway says so on start).


## 2026-11-03 — Delete src/lib/offline-queue.ts

- **Decision:** the teammate's `src/lib/offline-queue.ts` (PR #1, merged 2 Nov) is deleted. `src/lib/queue.ts` is the one phone store and `src/lib/sync.ts` the one sync.
- **Why:** it was a second queue with its own state names that marked a report received on any HTTP 200 and kept data in memory, which breaks invariants 1 to 3. Nothing imported it. The reliability-sprint review and the T06/T07 readiness review both flagged it as a parallel abstraction. It stays in git history (commit `16a2fc9`) if any idea in it is wanted later. Its one good idea, treating a permanent 400/422 as "needs review" instead of retrying forever, is open decision D1.
- **Decided by:** team lead, 3 Nov 2026 ("delete src/lib/offline-queue.ts, then run the full check"). `npm run check` after the deletion: exit 0, 41 files, 709 passed, 1 todo, lint with no warnings.

## 2026-11-03 — Backend hardening stays additive; the wire format is not rewritten

- **Decision:** the backend keeps its locked wire format (snake_case fields, `{error, reason}` bodies, the report `id` as the idempotency key). Hardening is additive only: request ids, health and readiness endpoints, outage-vs-defect logging, strict edge ids, tests, CI. A camelCase / new-error-envelope / `Idempotency-Key` rewrite was offered and declined. A PIN-attempt limiter and a migration runner were also left out on purpose.
- **Why:** the phone code, the tests and plan section 4 already depend on the current shapes, and the plan says to refuse an old database rather than migrate it.
- **Decided by:** team lead, 3 Nov 2026 (chose "Additive hardening only").

## 2026-11-03 — Team lead decisions D1, D3 to D7

Quoted from the team lead, 3 Nov 2026, with what was done about each.

- **D1 — Approve:** "permanently rejected 400/422 reports get a separate delivery_status = requires_review; they remain visible, are excluded from automatic retries, and can only be retried explicitly." Implemented in `src/lib/queue.ts` and `src/lib/sync.ts`. `delivery_status` (`pending | sent | requires_review`) is **derived** by `deliveryStatus()` from the stored report (`state` plus a `rejection` record), not stored as its own field, so it cannot disagree with the report state. The five report states and `state.ts` are unchanged. Contract in `docs/HANDOFF.md`.
- **D3 — Defer:** "do not add the PIN-attempt limiter before the demo." Not built.
- **D4 — Approve:** "confirm schema version 4 and implement acknowledged-SOS polling only if it matches the existing API contract." Schema version 4 is confirmed. The polling uses the existing `GET /api/status/:id`, whose contract already returns `state` and `locate_requested_at` for any report id regardless of state, so it matches; no contract change was needed.
- **D5 — Wait:** "defer T18's rule-based integration until T13's classifier contract is defined, unless T18 is needed for a demonstrable end-to-end flow." Not started.
- **D6 — Keep blocked:** "hospital numbers, Bangla names, and open-space fencing status require your factual confirmation." Unchanged; still waiting on the team lead.
- **D7 — Accept selectively:** "accept T01 and the backend-hardening work; do not accept T06, T07, T10, or T20 as product-complete while they are logic-only." Recorded in `docs/TASKS.md`: T01 ticked; the backend-hardening work (review follow-ups R4 to R13, request ids, `/api/health` and `/api/ready`, the concurrency and two-process tests, CI, strict edge ids, outage-vs-defect logging) marked accepted. T06, T07, T10 and T20 stay open. Nothing else is marked accepted.

## 2026-11-03 — AI-first web triage replaces the offline-PWA focus and T13/T18

- **Decision (team lead, 3 Nov 2026, chose "Replace the plan"):** the project direction is AI-assisted earthquake incident triage for a rescue coordinator, shown as a web-only demonstration on the existing gateway. T13 (classifier) and T18 (AI triage and brief) are replaced by the `IncidentAssessment` contract and tasks AI-1 to AI-9 in `docs/TASKS.md`. The team lead then wrote **Master Plan v4** at the top of `docs/MASTER-PLAN-v3.md` (commits `bf7368f`, `ab6f11c`); its section 7 assessment schema matches the built contract field for field. `CLAUDE.md` has **not** been edited; the remaining edits and one open question (who may start an AI call, given that plan v4 excludes verifier PIN authentication from the demo) are in `docs/AMENDMENT-AI-TRIAGE.md`.
- **First slice (team lead):** text only (images later, as a separate bounded endpoint); push to `main` as before (not a branch); invariants 3, 6, 7, 8, 9 and the five-state model stay as they are.
- **Built so far:** AI-1 contract and validator, AI-2 provider boundary with a deterministic **mock** only, AI-3 `POST /api/assess/:id`. **No real model (Gemini or Groq) is connected yet**; `AI_PROVIDER=gemini` answers `not_implemented` rather than falling back to the mock.
- **Schema version 5** adds the `assessments` table (assessments live beside reports; reports stay immutable). Anyone with a local `gateway.db` must move it aside.
- **Why:** the AI should do the ambiguous work (reading Bangla, English and mixed text, estimating priority with evidence and uncertainty) while ordinary code keeps validation, state, auth and idempotency, so a model mistake can never change an authoritative report.
- **Decided by:** team lead (direction, replacement of T13/T18, text-first, push to main); the assessment fields, the 0.6 confidence floor, the 20 calls a minute demo throttle and the 3-attempt cap are mine, proposed in the amendment for confirmation.


## 2026-11-03 — One in-place migration (5 -> 6) for the human-review timeline

- **Decision:** the gateway upgrades a schema 5 file to 6 in place, and only that. Every other version is still refused untouched. Earlier the team lead left a general migration runner out on purpose (additive hardening only); this is one narrow, tested step, not a runner.
- **Why:** the human-review workflow needs a review status and an append-only timeline, and a coordinator should not lose existing reports to add them. The step is one transaction, idempotent, and rolls back to a working version 5 file on any failure (`src/lib/db.migration.test.ts`).
- **Decided by:** the team lead, 3 Nov 2026, approving the Step 0 gap list ("ok"). The review status lives beside `reports.state` (which `state.ts` owns and is untouched), not inside it.

## 2026-11-03 — Public web version (online, offline as fallback)

- **Decision (team lead, 3 Nov 2026, in chat):** a native app is not possible now, so QuakeShield is a fully web product. It may use the internet when available (live earthquake feeds), with offline as the fallback for saving and queueing reports. The audience is the public. The Sismik earthquake tracker is the design reference for layout and for four features: earthquake map + list, emergency screen, nearby assembly areas, earthquake detail + statistics.
- **Not changed yet:** `CLAUDE.md`, the plan, the design system and the code. The proposed edits and six open questions (colours, light/dark, "I'm OK" wording, who confirms hazards, which feeds, plan v5) are in `docs/AMENDMENT-PUBLIC-WEB.md`. Tasks W1–W7 are in `docs/TASKS.md`.
- **Kept:** the coordinator workspace, AI triage and review timeline stay in the repo; they are no longer the focus. Sismik is a reference for ideas only: no copied assets, branding or text.

## 2026-11-03 — W1: public web version approved

- **Decision:** the team lead approved `docs/AMENDMENT-PUBLIC-WEB.md` in chat ("approve"), accepting every proposal: magnitude on its own purple scale with blue assembly markers; public pages light by default; "I'm OK" / "আমি ঠিক আছি" instead of "safe"; only a verifier confirms hazards, the public only reports; USGS first, EMSC second; a Master Plan v5 section at the top of the plan file.
- **Applied:** `CLAUDE.md` (intro, read-first, invariant 3 reworded, new invariant 10, working rule, layout, a "Public web version" section), plan v5 at the top of `docs/MASTER-PLAN-v3.md`, a plan v5 block at the top of `design-system/quakeshield/MASTER.md`. W1 ticked in `docs/TASKS.md`.
- **Not changed:** `state.ts`, the report contract, chip texts, endpoints. The "I'm OK" string is added to `strings.ts` in W4, with a test.

## 2026-11-04 — W3: 14 days of earthquake data from the USGS month feed

- **Decision (the user, 4 Nov 2026, in chat: "Month feed, trim to 14 days"):** the W2 feed (`2.5_week`) covered only 7 days, but W3 asks for 14 days of statistics. The server now fetches `2.5_month` and keeps only the 14 days before the feed's own `metadata.generated` time (the fetch time if missing). The list, the map and the statistics all cover the same 14 days.
- **Cost:** the `/api/quakes` answer is about twice as large. The parser and the wire format are unchanged.
- **Statistics window:** Asia/Dhaka calendar days ending on the day the copy was fetched, never the device clock, so an old copy does not show empty recent days.

## 2026-11-04 — AI-3b: assessment after the response, with next/server after()

- **Decision:** `POST /api/submit` no longer waits for the AI. It saves, answers with the receipt and `assessment.status: "pending"`, and runs the assessment after the response with `after()` from `next/server`. This keeps the user's Slice 1 choice ("server-side, inside the report submit flow") and the TASKS rule "after the receipt is returned, never before".
- **Why not the alternatives:** waiting in the request makes a reporter's confirmation depend on the AI (up to two 8 s attempts with a real provider); a client-triggered second request depends on the tab staying open; a new job queue is more than this needs.
- **Reliability:** the task never throws; failures are recorded on the timeline with a code. A crash or throttle can leave a report unassessed, so every run also completes up to 2 other missed reports (newest first, attempt cap and throttle still apply). Once-per-version, the 3-attempt cap and the in-process one-at-a-time rule are unchanged (`assessments.ts`). Checked on `next start`. Tests replace the runner through one seam and await every task.
- **Changed contract:** the first `/api/submit` answer for a new report has `assessment: {report_id, report_version, status: "pending"}` instead of a finished assessment. A repeat returns the stored assessment. `GET /api/incidents/:id` is new and read only.

## 2026-11-04 — Plan v6: AI incident triage is the product

- **Decision (project owner, 4 Nov 2026, in chat, answering four questions on the final master build prompt):** "Adopt, update docs first"; "Extend the one contract" (`uncertainty` and `summary` join `IncidentAssessment`, no second contract); "Yes, hedge-aware mock"; AI-3b "Accepted, go on to AI-4".
- **Effect:** plan v6 at the top of `docs/MASTER-PLAN-v3.md` replaces plan v5 as the direction. `CLAUDE.md` intro and read-first lines point to plan v6. `docs/TASKS.md` has a new top block: AI-4, AI-5, AI-6, AI-8, then a real provider. W4–W8 are parked; W2 and W3 stay as supporting context.
- **Not changed:** the invariants, the report object, chip texts, `state.ts`, endpoints, and every reliability behaviour already built.

## 2026-11-04 — Plan v7: disaster intelligence and rescue coordination (Master Engineering Directive)

- **Decision (project owner, in chat, 4 Nov 2026):** after stages A–H, the owner answered every discovery round ("yes", "yes all", "yes", "yes"), made four Stage I decisions, and approved the direction with "go ahead".
- **Stage I decisions:**
  - submission **Thu 19 Nov 2026**;
  - **fresh schema 7** (ADR 0005);
  - **all six** contract and invariant changes ("Approve all six"):
    - PIN routes retired;
    - `/api/hazards` coordinator-only;
    - `/api/status/:id` gains `assessment_status` and `/api/submit` returns only the receipt and that status;
    - invariant 9 names a signed-in coordinator;
    - the plan v6 scope freeze is lifted for the slice;
    - missions start as "requested";
  - the official incident priority is **coordinator-set**, with the AI's priority shown as a suggestion.
- **Owner's non-negotiables N1–N6** are in `docs/SPEC.md` §0.
- **Effect:**
  - plan v7 at the top of `docs/MASTER-PLAN-v3.md`;
  - `CLAUDE.md` intro, deadline, read-first, invariant 9, locked-contract notes and layout updated;
  - a new top block in `docs/TASKS.md` (S0–S10);
  - ADRs 0001–0005 accepted.
- **Evidence:** `docs/AUDIT-2026-11-04.md`, `docs/research/2026-11-04-dhaka-emergency-response.md`, `docs/REVIEW-2026-11-04.md` (37 findings with dispositions).

## 2026-11-04 — Product Direction v2 and Master Plan v8

- **Decision (project owner, in chat, 4 Nov 2026, "S4 Authorization: Reconcile, Build, Verify"):** Product Direction v2 is approved and recorded in `docs/PRODUCT-DIRECTION-v2.md`, and it wins over conflicting v7 product assumptions. Master Plan v8 (top of `docs/MASTER-PLAN-v3.md`) supersedes v7 as the execution plan; v7 is kept as history.
- **Changed from v7:**
  - multi-hazard positioning (earthquake full; flood and cyclone examples);
  - three AI capabilities, with coordinator-requested deeper analysis;
  - a real provider allowed for synthetic, labelled demo data only (real citizen data stays gated on legal review);
  - the 250 m grid is now required;
  - a Shyamoli demo scenario with replay/reset.
  - **Deadline: Fri 20 Nov 2026**, replacing "Thu 19 Nov".
- **Kept:** every v7 engineering decision (N1–N6, ADRs 0001–0005, schema 7, transition tables, route dispositions, security). Missions still start as `requested` (Stage I); screens may say "Team requested".
