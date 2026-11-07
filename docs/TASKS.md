# Rokkha tasks

One task per Claude Code session, in order. Tick the box only after the "Done when" is confirmed on a real phone (or by curl for API tasks). Commit after each tick.

Session opener, every time:
> Read CLAUDE.md and docs/TASKS.md. Do task T0X only. Write the test first. Stop at its Done-when.

## Plan v11 — flood risk first (owner, 7 Nov 2026) — this block wins over everything below
Rokkha's **primary product is flood risk intelligence** (One Concern + 7Analytics combined: see risk before, forecast it, count what is exposed). The **rescue system is secondary**: kept, and shown last as "when it floods anyway". Decision: `docs/DECISIONS.md` (7 Nov, Plan v11). Deadlines unchanged. Built work (S0–S8b, S9a-1, F1, F1.5, M2, M-E) stays.

Order (owner; dates fit into the compressed schedule below in this order):
- [ ] **K1 + K2** City risk view (exposure counts per cell and per area) and "What if?" (SCENARIO), with Compare (baseline vs scenario).
- [ ] **R2** Site risk report.
- [ ] **S9a-2** Warnings (AI suggests, a coordinator issues).
- [ ] **D1** Deploy.
- [ ] **X1** First impression: the landing page leads with the risk map.
- [ ] **S9b** Real language model, reduced.
- [ ] **S9c** Flood-aware access, simple or cut.
- [ ] **S10** Demo scenario.
- [ ] **S11** Proof and freeze.

## Plan v10 — Rokkha (owner, 7 Nov 2026) — superseded in order and emphasis by Plan v11 above
Plan: [docs/PLAN-v10.md](PLAN-v10.md). Decision: `docs/DECISIONS.md` (7 Nov). Supersedes Plan v9 for everything after S8; S0–S8b stay as built. Deadlines unchanged (preliminary Fri 20 Nov 23:59 BST; freeze Sun 20 Dec 18:00; final Thu 24 Dec 24:00 BST; Congress Day Sat 26 Dec).
Invariants 11 and 12 are in CLAUDE.md (owner, 7 Nov: merged text).

Before the preliminary:
- [x] **S8b** Citizen sees the team (7–9 Nov). Built and approved by the owner 7 Nov.
- [x] **S9a-0 Grid export** (first; a teammate is waiting): `npm run grid:export -- <area>` → `data/areas/<id>.cells.geojson`, cell ids exactly as `grid.ts`. Spec: `docs/specs/S9a-flood.md` step 0.
  **Built 7 Nov.** Old Dhaka 96 cells, Shyamoli 49. Each feature: `id` (`r<row>c<col>`, row 0 south, col 0 west), `row`, `col`, `centre_lat`, `centre_lon`, a [lon, lat] polygon. The last row and column can overhang the area box (grid.ts rounds up); the app counts only points inside the box. A test fails if the committed files drift from `grid.ts`.
- [x] **R1** Rename to Rokkha (রক্ষা): app title, visible strings (English and Bangla), README, docs headings. Repo name, code identifiers and data-testids stay (10 Nov).
  **Built and approved 7 Nov.** `APP_NAME`/`APP_NAME_BN` in strings.ts; title "Rokkha · রক্ষা"; `brand.test.ts` fails if a visible string or page says QuakeShield. Historical plan sections, research and the progress log keep the old name. Map fix: on the light maps, labels drawn on the map were white on near-white (wrong token); the team label now sits to the right of its dot, clear of the copyright box and the person's pin.
- [ ] **S9a-1** Flood forecast per cell 24/48/72 h (Open-Meteo GFS + GloFAS), reasons, report boost, REPLAY; baseline rule until the model lands. Spec: `docs/specs/S9a-flood.md` part 1.
  **Built 7 Nov, awaiting browser confirmation.** `flood.ts` (windows, points rule `flood-rules-1`, levels, reasons, report boost), `flood-susceptibility.ts` (baseline-1 from `data/areas/<id>.cell-features.json`, built by `npm run area` via `data/cell-features.py`; the model file behind the same interface), `flood-feed.ts` (Open-Meteo GFS hourly and GloFAS daily, at most hourly; river record daily; last copy kept), `flood-board.ts` + `GET /api/ops/flood` (coordinator only), `flood-view.ts` + `FloodPanel` + the map layer on `/ops`. River: the GloFAS cell 23.675 N, 90.375 E (the cell inside the box carries under 10 m³/s); a cell is usable only with a median flow of at least 50 m³/s; Shyamoli runs on rain only and says so. REPLAY: `npm run flood:replay`, the GFS forecast issued by 26 May 2024 18:00 Dhaka (Cyclone Remal; 184 mm fell in Dhaka on 27 May, the wettest day of 2024–25 in ERA5), rebuilt only from runs made at or before that time: 150 / 188 / 192 mm in 24 / 48 / 72 h; river from GloFAS's own record (said on screen), peaking at 526 m³/s against a 90th percentile of 372. Reports raise risk only on the latest forecast. Code review fixes: no hindsight in the replay, missing hours always shown, plain-word model reasons, river reasons as codes, rain totals shown.
  Open for the owner: the new route; without the river a cell tops out at High (rain 3 + susceptibility 2); flood strings are English only (like /ops).
- [x] **F1** Feni, the main flood area (owner, 7 Nov). **Approved by the owner 7 Nov**; follow-ups (demo:reset seeds both areas, Feni team bases, `/report` area from location or `DEMO_AREA`) in DECISIONS. Spec: `docs/specs/F1-M2-feni-flood-map.md` part 1.
  **Built 7 Nov, awaiting browser confirmation.** `data/areas/feni.json` (2.9 × 2.9 km: town centre, Feni General Hospital, schools, low land east), built with `npm run area -- feni --fetch` (144 cells, 8401 buildings, 563 street nodes). `/ops` switcher: Feni (default) and Old Dhaka; Shyamoli kept in code only. REPLAY `data/replays/feni-2024-08-19.json`: GFS issued 19 Aug 2024 18:00 Dhaka forecast 36 / 45 / 47 mm in 24 / 48 / 72 h; GloFAS's nearest cell is a stream (median 23 m³/s), so rain only; every cell Low: the forecast missed the flood (DECISIONS). Seed `--area feni`: 12 SIMULATED reports. Replay now applies the "river too small" rule too.
- [ ] **F1.5** "The forecast missed" (owner, 7 Nov). **Built 7 Nov.** Upstream rain in Tripura was not forecast either (22–51 mm in 72 h), so no upstream reason was added; `/ops` REPLAY compares "Forecast at the time" (Feni all Low) with "Rain that fell (ERA5 reanalysis)" (all Moderate). DECISIONS and ADR 0006.
- [ ] **M-E** SOS surge detection (owner, 7 Nov). **Built 7 Nov, awaiting browser confirmation.** Rule, card on Do this next, red outline, `GET /api/ops/surges`, demo `--surge`. DECISIONS.
- [ ] **M2** The flood map (spec part 2). **Built 7 Nov, awaiting browser confirmation.** Copernicus DEM clip, HAND extents at 0.5/1/2/3 m, stage table (assumed), building risk, time slider with Play (Now/Start, +24, +48, +72 h), 2D/3D buildings, impact strip, model drop-in (per-cell probability, version, metric). DECISIONS.
Compressed schedule (owner, 7 Nov): everything built by Wed 18 Nov.
- [ ] **K1** City risk view: exposure counts per cell from OSM; never people, casualties or money (Wed 11 Nov).
- [ ] **K2** "What if?" scenario runner, labelled SCENARIO (Wed 11 Nov).
- [ ] **D1** Deploy: free always-on VM, HTTPS, persistent disk; backup laptop + Cloudflare Tunnel (Wed 11 Nov).
- [ ] **S9a-2** Flood warnings (Thu 12 Nov). Spec: `docs/specs/S9a-flood.md` part 2.
- [ ] **S9c** Flood-aware access (Fri 13 Nov).
- [ ] **M1** Model + "where water collects" (Sat 14 Nov).
- [ ] **S9b** Real language model on synthetic data (Sun 15 Nov).
- [ ] **S10** Demo scenario + **X1** first impression (Mon 16 Nov). X1 spec: `docs/specs/X1-first-impression.md`.
- [ ] **S11** Proof (Tue 17 Nov).
- [ ] **Buffer** (Wed 18 Nov).
- [ ] **P1** Preliminary package (19–20 Nov 23:59 BST).

Cut order and never-cut list: Plan v10 §4. Freeze stays Sun 20 Dec 18:00; final Thu 24 Dec 24:00 BST.

## Plan v9 (owner, 7 Nov 2026) (superseded after S8 by Plan v10)
Decisions: `docs/DECISIONS.md` (7 Nov). Product: `docs/PRODUCT-DIRECTION-v2.md`. S0–S7.1 are built (Plan v8 block below).
- **Preliminary submission: Fri 20 Nov 2026, 23:59 BST.** Written sections and a working prototype link.
- **Final submission: Thu 24 Dec 2026, 24:00 BST.** Demo link, repository, 3–5 min YouTube video, tool and MCP disclosure, prompt library, data and AI provenance.
- **Congress Day: Sat 26 Dec 2026.** Live 3-minute pitch.
- **Feature freeze: Sun 20 Dec 18:00.** The 17 Nov freeze is dropped. 21–23 Dec: stabilization and the final package only.
- **Demo area: Old Dhaka, Buriganga riverfront** (Lalbagh Fort – Chawkbazar – riverfront; about W 90.385, S 23.705, E 90.405, N 23.722, to be checked on OSM). Replaces Shyamoli.

Ticket dates approved by the owner (7 Nov). Order is fixed: S8a, S8, S8b, S9, deploy, then S10 and S11.

- [ ] **S8a Any area: Old Dhaka (main) and Shyamoli (second) (Sat 7 – Mon 9 Nov).** `data/ward.json` becomes `data/areas/<id>.json`; one build command per area (map tiles, glyphs, graph); an area switcher on `/ops`; Old Dhaka built and checked on OSM as the main demo area; Shyamoli kept as `data/areas/shyamoli.json`, the second area that proves any-area. Text that calls Shyamoli *the* demo area changes; Shyamoli itself stays.
  Done when: both areas build from one command each; `/ops` switches between them; Old Dhaka is the default; the map renders with the network unplugged for the selected area.
  **Built 7 Nov, awaiting browser confirmation.**
  - **Data:** `data/areas/old-dhaka.json` (+ `old-dhaka.osm.pbf`, fetched from Overpass on 7 Nov, 690 KB) and `data/areas/shyamoli.json` (+ its original extract). The Old Dhaka box was checked on OSM: Lalbagh Fort, Chawkbazar, Babu Bazar bridge, 27 ghats, 10 hospitals and the river are inside; Sadarghat (about 90.410 E) is just east of it.
  - **One command per area:** `npm run area -- <id> [--fetch | country.osm.pbf]` (`data/build-area.sh`) writes `public/map/areas/<id>/` (`area.pmtiles`, `build.json`, `graph.json`). Old Dhaka: 0.85 MB map, 872 nodes / 1088 edges. Shyamoli rebuilt the same way: identical edge ids to before. `npm run map`, `npm run graph`, `data/ward.json` and the single-ward files are gone.
  - **Code:** `src/lib/areas.ts` (replaces `ward.ts`): `AREAS`, `DEFAULT_AREA_ID = "old-dhaka"`, `areaOrDefault`, `areaFiles`, `styleForArea`. `MapView` takes an `area`; the shared style is pointed at that area's pack. The server accepts a hazard street from any area's graph. `/ops` has an area switcher (remembered in the browser) and the area map; the incident list still shows every incident. `/report` shows Old Dhaka.
  - **Tests:** every data check runs for every area (`areas.test.ts`, `graph.test.ts`), including that every `data/areas/*.json` is registered and that the owner's landmarks are inside Old Dhaka; `styleForArea` changes only the source.
  - **Browser** (production build): `/ops` at 1280 px opened on Old Dhaka, switched to Shyamoli (its own tiles, build and graph loaded) and kept the choice after a reload; `/report` at 390 px shows Old Dhaka; every request went to the local server only.
  - **Widened 7 Nov (owner):** east edge 90.405 → 90.414, so Ahsan Manzil (90.4062 E) and Sadarghat (90.4093 E) are inside (checked on OSM). Rebuilt with `npm run area -- old-dhaka --fetch`: 1.29 MB map, 1361 nodes / 1739 edges, a 1.1 MB extract.
  - **For S8:** the Buriganga draws as thin water lines, not a filled river (its riverbank is likely a multipolygon the tile step does not fill). `/report` shows only the main area; a device location works anywhere.
- [ ] **S8 Map + rescue operations board, 250 m grid (Tue 10 – Fri 13 Nov), on Old Dhaka.** Spec: `docs/specs/S8-map-board.md`.
  **Part 1 built and confirmed (7 Nov). Part 2 built 7 Nov, awaiting browser confirmation.**
  - **Part 2:**
    - **Grid** (`src/lib/grid.ts`, 250 m cells, deterministic): no reports / reports with count and latest time (and "team on site" when a team is there) / "assessed" with the time a team submitted a field observation or a rescued count there (owner, 7 Nov). Report counts only, never people. The legend always says "No reports does not mean no survivors."; a one-line limitation note covers reports near a cell edge.
    - **Hazards:** their own overlay in purple (red, orange and yellow mean priority only); dashed = reported, solid = confirmed. Seeded hazards sit on streets of 40 m or more so the line shows beside its marker.
    - **River and landmarks:** `--fetch` also downloads the river areas that cross the box whole, so the Buriganga is a filled blue area. `data/landmarks.py` writes `landmarks.json` per area: the area file's named places (Lalbagh Fort, Chawkbazar, Ahsan Manzil, Sadarghat) and every named ghat, in English and in Bangla only where OSM has it. HTML markers; ghats from zoom 16.
    - **Dark ops map** (`src/lib/map-theme.ts`): neutral greys, no red, orange, yellow or green in the base map, blue water.
    - **Legend and switches** for grid, incidents, hazards, teams and landmarks; the layers never merge into one score.
    - **Opening view:** one zoom from Dhaka to the area, skipped if the user prefers reduced motion.
    - **Owner's extras:** "AI" stays visible on clustered markers; team bases show as "SIMULATED base".
    - **Changed by the review (Standards + Spec):** the opening zoom is no longer cancelled by the first resize, and the map stays on the area afterwards; map and legend text moved into `strings.ts`; one hazard colour, apart from the hospital icon; landmarks respect a switch flipped before they load; a team on site marks the cells of its incident's reports; a text summary of the grid for screen readers; `waterway=riverbank` areas are filled too; no labels under 12 px; the hazard popup says "confirmed by a coordinator".
    - **Notes:** the seeded building's notes say "trapped" in each language so the local mock reads them as one incident type and suggests linking them; another AI provider may suggest differently. Landmarks use OSM `name:bn`, or OSM's own `name` when it is in Bangla script (approved by the owner, 7 Nov).
    - **UI pass for testing (owner, 7 Nov):** `/ops` on a phone has tabs (Map, Do this next, Incidents, Details; desktop unchanged); readable "Do this next" cards (one full-width button, the AI's first doubt plus a count); a mission step bar on `/ops` and `/field` (`src/app/components/MissionSteps.tsx`); "Last update: … ago" with a failed-refresh warning on `/ops` and `/field` (`LastUpdate.tsx`); bigger buttons and inputs on `/field`; a three-step line on each report in `/report` ("Saved on this phone → Received by the server → Seen by a coordinator", `reportStep()`). No new dependencies; every `data-testid` kept.
    - **Not browser-checked after the review fixes:** the opening zoom and the seeded hazard lines (the session cookie for the scripted check is no longer read into the tool's log); please look at both.
  - **Fix:** aborting the last mission returns the incident to open/verified (`leaveResponseIfAllAborted`, SPEC §2).
  - **Board:** `/ops` is map-first: incidents by priority (AI-suggested marked AI), missions labelled SIMULATED at their incident, "Do this next" (`src/lib/board.ts`: priority, then waiting time; one button each), the incident list, details below the map. The list API carries location, sources, people conflict, pending suggestions, missions and the AI's confidence and doubts. Teams have declared bases for "suggested: nearest free team". Refreshes every 5 s.
  - **Demo reset (owner, 7 Nov):** `npm run demo:reset` refuses while a server answers, moves the demo database aside (kept as `<db>.before-reset-<time>`, never deleted, git-ignored), creates the users and seeds Old Dhaka with `--assess` through the real handlers. The Shakhari Bazar building's four reports get pending AI link suggestions (one click each in `/ops`); nothing is linked automatically.
  - **Seed:** `node scripts/seed-demo.mjs` (default `--area old-dhaka`) posts 10 SOS and 2 road hazards in real Old Dhaka lanes; one Shakhari Bazar building has 4 reports from 3 phones disagreeing on people. Each report opens its own incident; with `--assess` the AI suggests linking them, and once a coordinator accepts, the card shows the people-count conflict.
  - **Browser** (production build): an SOS from `/report` was on the `/ops` board in 3.5 s; "Do this next" pre-selected the nearest free team (Kestrel, 1049 m from its simulated base near Lalbagh Fire Station); `/field` acknowledge, en route and on site each showed on `/ops` in 4.3–4.7 s without reloading; a field responder sees no coordinator controls; anonymous `/api/ops/*` is 401; the area switch works.
  - **Changed by the review (Standards + Spec):** waiting counts from when the incident was opened (an approval from the completion report); a card says when the AI has open suggestions; the suggested team keeps its SIMULATED label and "simulated base near" wording; focus stays on "Do this next" after an action; the detail team choice is not reset by the 5 s refresh; the detail panel is no longer a live region; the area select no longer overflows at 390 px; stale module comments fixed.
  - **Known limits (part 2 or later):** clustered markers hide the "AI" mark; hazard-report incidents no longer have their own marker outline (hazards get their own overlay in part 2); the board list runs per-incident queries every 5 s (fine at demo scale). The `in_response → open/verified` transition was approved by the owner on 7 Nov. Part 1 confirmed in the browser by the owner, 7 Nov.
  - **First:** fix an incident staying "in response" after all its missions are aborted.
  - Then the old S8 plus the grid, with these visual goals: dark ops map; the Buriganga in blue; Bangla + English landmark labels as HTML markers; incidents by priority; teams on the map; 250 m heat grid of possibly trapped people (with its legend); lanes coloured by estimated vehicle access (labelled estimate); ghats marked; an opening zoom from Dhaka to the area; an AI "Do this next" list (advisory).
- [ ] **S8b Citizen sees the team (Sat 14 – Sun 15 Nov).** Invariant 7 amended (owner, 7 Nov). Once a real mission's team has marked itself en route, `/report` shows the team, distance and ETA (labelled estimates, with the age of the last update; older than 5 minutes shown as out of date) and a Signal button when the team is near (reuse the W8 flash + tone and the locate request). When the mission ends: completed → "The team marked this rescue as complete."; aborted → "The team's mission was stopped. Your report is still with the coordinators."
  **Built 7 Nov, awaiting browser confirmation.** `src/lib/team.ts` (server: positions, signals, `citizenMission`), `src/lib/team-view.ts` (pure: the citizen's lines, when to show "Signal the team", the SIMULATED walk), `/report` team panel (English and Bangla; map with the person's pin and the team's dot; "Signal the team" within 100 m or on site, with flash, tone and vibration), `/field` team tools (signal alert with the person's pin, distance, map, GPS switch, SIMULATED movement switch, "Found: N people" for the completion count). Routes: `/api/status/:id` `mission`, `POST /api/signal/:id`, `POST /api/ops/missions/:id/position` (DECISIONS, 7 Nov). Bangla lines are engineer-written and await review (NC5).
  Review fixes (7 Nov, after code-review since 8e50f42): "completion reported" already reads "The team marked this rescue as complete." and ends signalling; ages use the gateway clock (`server_time`); out of date only when older than 5 min; a mission stopped before the team set off shows nothing (the citizen was never told a team was coming); only the headline is a live region; signal overlay: Escape, focus kept and returned, audio resumed, no flashing under "reduce motion"; /field signal alert announced once per signal; walk restarts if the person's place changes and shows when a position could not be shared; base label says "SIMULATED base"; the completion button reads "Found: 2 people" as the count is typed.
  Agent browser check (7 Nov, production build, 390 px, scratch database): SOS → mission requested (citizen sees nothing) → acknowledged → on the way (citizen: "Rescue Unit Heron is on the way", about 502 m, about 7 min, estimate) → SIMULATED walk: 502, 446, 384, 353, 311, 246, 222, 181, 107, 89 m over 50 s → "Signal the team" at 89 m → overlay (focus on Stop; Escape stops) → /field "The person is signalling" with the pin → on site ("has arrived nearby.") → "Found: 2 people" → citizen "The team marked this rescue as complete." with Bangla; no sideways scroll. Open: on the citizen map the team's label can sit under the attribution box when the dot is near the bottom edge (the legend line names the dot). Owner browser check pending.
- [ ] **S9 AI v2 (Mon 16 – Wed 18 Nov).** As the Plan v8 S9, plus a **"before" layer**: an AI risk estimate per 250 m cell from density, building-age and lane-width proxies; synthetic and labelled; advisory.
- [ ] **Deploy (by Thu 19 Nov, before the preliminary package).** A free, always-on cloud VM with a persistent disk (SQLite file) and HTTPS; the production build (`npm run build && npm start`); secrets only in the server's environment; synthetic, labelled demo data only. Backup: the laptop with a Cloudflare Tunnel. No paid services.
  Done when: the HTTPS link serves `/report`, `/ops` and `/field`; a report saved there survives a restart of the app and of the VM; the backup tunnel has been tried once.
- [ ] **Preliminary package (Thu 19 – Fri 20 Nov 23:59 BST).** Written sections and the working prototype link from the deploy ticket.
- [ ] **S10 Old Dhaka demo scenario (after 20 Nov; date to set).** Replay/reset through the real workflows, simulated labels, a live public report possible.
- [ ] **S11 Proof and freeze (by Sun 20 Dec 18:00).** End-to-end run, independent review, freeze.
- [ ] **Final package (21 – 24 Dec 24:00 BST).** Demo link, repository, 3–5 min video, tool/MCP disclosure, prompt library, data and AI provenance.

Non-code tickets (owner; ids NC so they do not clash with the non-negotiables N1–N6):
- [ ] **NC1** Business model one-pager.
- [ ] **NC2** NRB advisor.
- [ ] **NC3** CloudCamp mentor request.
- [ ] **NC4** Second eval labeller (still needed for the 30-report set).
- [ ] **NC5** Bangla for all new citizen strings (the `cs_*` and `rp_*` keys added in S7 and S7.1 are English only).
- [ ] **NC6** AI-use log for the prompt library.

## Plan v8 (owner, 4 Nov 2026) — superseded by Plan v9 above where they differ; S4–S7.1 records kept
Product: `docs/PRODUCT-DIRECTION-v2.md`. Plan: Master Plan v8 (top of `docs/MASTER-PLAN-v3.md`). Submission **Fri 20 Nov 2026**;
feature freeze **Tue 17 Nov 18:00**; Wed 18 – Thu 19 Nov stabilization only. S0–S3 below are done; the old S4–S10 text
below is replaced by these tickets:

- [x] **S4 People counts and conflicts (built 4 Nov).** Per-source counts (reports now; coordinator-verified count), conflicts flagged, never added; AI-suggested vs coordinator priority (SPEC §9).
  Done when: tests prove no sum or difference is ever produced, non-overlapping report ranges are a conflict, only a coordinator records a verified count (N1) and history is kept (N2), and the work list sorts by coordinator priority, else AI-suggested; in the browser `/ops` shows "2–5 possibly trapped (report …) · 1 (report …) · conflict" and a verified count with name and organisation.
  **Built 4 Nov 2026, awaiting browser confirmation.**
  - `src/lib/people.ts` (pure: ranges, conditions, conflict, per-condition view, AI-suggested priority).
  - `people_counts` table: append-only, additive in schema 7; report counts are read from the reports themselves.
  - `incidents.ts`: `recordVerifiedCount` (coordinator only); the view gains `people` and `ai_suggested_priority`, and verified counts appear in the history; the list sorts by coordinator priority, else the AI suggestion.
  - `POST /api/ops/incidents/:id/people`; a People section on `/ops`.
  - Tests: `people.test.ts` (11), 9 in `incidents.test.ts`, 1 in `api/ops.test.ts`.
  - Browser (production build, 1280 and 390 px): "2–5 reported · 1 reported · Reports disagree", "AI suggests: urgent (advisory)", verified count with name and organisation, invalid range refused, no total anywhere.
  - **Independent review fixes:**
    - Deterministic history order at the same millisecond.
    - A link that would empty an incident holding a verified count is refused (409 with the reason), so the official count stays visible.
    - `max` is required on the route (null means "or more"); "0 or more" and a non-text note are refused.
    - The AI suggestion uses the current report version only.
    - Shared `rangeLabel` and `PRIORITY_RANK`; a separate `TimelineType`.
    - "number not given" wording; condition names in the history.
    - Rule refusals are shown with their reason instead of "someone changed it".
    - Stronger tests: no derived number at all, recompute after unlink, hazard reports, route input, citizen answers carry no people data.
  - **Regression caught by the two-process tests and fixed:** a new import pulled a JSON file into plain-Node children. `REPORT_VERSION` moved to `assessment.ts`, which also removed an import cycle.
  - **Not changed:**
    - Recording a count clears the "reopened" flag, like every other coordinator action.
    - The work list runs two small queries per incident: fine at demo scale, revisit in S8.
- [x] **S5 Individual incident intelligence (built 4 Nov).** As the old S5 below.
  **Built, awaiting browser confirmation.**
  - **Contract:** gains `uncertainty` and `summary` (prompt `triage-v2`). Evidence must quote the report's own text (validator `reportText`; blocks cross-report injection).
  - **Hedge-aware mock:** a reporter's doubt gives confidence 0.65 (above the 0.6 floor, so a hedged life-safety report keeps its priority) and is listed as uncertainty. Injection text is left unclassified.
  - **AI suggestions** (link and priority) are stored when an assessment is stored. A coordinator accepts or rejects each once, through `POST /api/ops/suggestions/:id/decision`; accepting runs the normal `link()` or `setPriority()` under the coordinator's name. The database enforces decide-once and no-delete.
  - **N5** is enforced by ESLint (`no-restricted-imports` on `src/lib/ai/**`) and `ai/boundary.test.ts`.
  - **Startup sweep:** assesses reports saved before a restart; bounded, never blocks startup.
  - **"Why this assessment?"** panel on `/ops`.
  - **Evaluation:**
    - `docs/eval/set.jsonl` (30 reports) was frozen in commit 661100f before the mock changed; `npm run eval` writes `docs/eval.md`.
    - Mock result on draft labels: injection 4/4, life-safety recall 12/13, false urgent 0/17, hedges 7/7.
    - Known misses, not tuned away: `en10` (a count contradiction with no keyword) and `mx03` (romanised Banglish "rasta block").
  - **Open dependency:** the labels are AI drafts. The owner and a second labeller must confirm them before any number is quoted.
  - **Independent review fixes:**
    - **Injection check:** it no longer swallows real emergencies ("System: the lift is stuck, people trapped"). It works per clause, and the instruction is never quoted.
    - **Accepting a suggestion** now states what the coordinator saw (the other report's incident; the official priority). A stale view is 409, and a priority already set is moot.
    - **Own-text check:** NFC normalisation, zero-width characters and curly quotes are handled; quotes shorter than 3 letters are refused.
    - **Below the floor** the summary and link ids are cleared.
    - **Hedge regex:** Bangla words are matched whole, curly apostrophes count, and "seems" alone no longer counts as doubt. A hedged clause with an unsafe claim is not quoted.
    - **Suggestion trigger** locks the provenance fields too.
    - **Startup sweep** runs only with the local mock; S9 decides the real-provider rule.
    - **N5 check** is recursive, catches dynamic imports and `require`, and also forbids the assessment store, auto-assess and ops-http.
    - **Eval:** injection is judged on the raw answer, the summary and uncertainty are checked too, a missing output counts as false urgent, unavailable outputs are counted, and `docs/eval.md` says the mock was written with these examples in view (training-set numbers).
    - React keys fixed.
  - **Known limits:**
    - The own-text rule constrains evidence only, not the other fields; the human reviewer stays the safeguard.
    - Accepting a link moves the *other* report into this incident; the UI says so.
- [x] **S6 Missions + `/field` (built 4 Nov).** As the old S6 below.
  **Built, awaiting browser confirmation.**
  - **Data:** `src/lib/missions.ts`; `teams` (database enforces `simulated = 1`), `missions` (only the status changes; never deleted), `mission_updates` (append-only, who and when).
  - **Lifecycle:** requested → acknowledged → en_route → on_site → completion_reported → completed, or aborted with a reason. Every step states its expected status (409 if stale).
  - **Who does what:**
    - Field steps: the assigned team's responders, checked server-side; a coordinator may record them under their own name.
    - Coordinator only: requesting, approving completion and aborting.
  - **Incident:** requesting a mission moves it to `in_response` (recorded); completing a mission never resolves it. A link that would empty an incident with a mission is refused.
  - **Rescued counts** are their own "Rescued (reported by a team)" line, never added to reports.
  - **Routes:**
    - `POST /api/ops/incidents/:id/missions`;
    - `POST /api/ops/missions/:id/updates`;
    - `GET /api/ops/missions` (a responder sees only their team's);
    - `GET /api/ops/teams`.
  - **Screens:** a Missions section on `/ops`; a mobile-first `/field`.
  - **Notes:** observations are recorded as notes on mission updates (the cut line's smallest form). `npm run users` also seeds the two simulated teams.
  - **Tests:** `missions.test.ts` (30), `api/missions.test.ts` (4 suites over HTTP).
  - **Browser** (production build; three profiles; 1280 and 390 px): the full workflow; Heron's direct API calls got 403; the incident stayed in_response; rescued shown beside reported.
  - **Changed by the independent review:**
    - A rescued count shows its mission's status: awaiting approval, approved, or from an aborted mission. It never says "Not verified".
    - An incident cannot be resolved while one of its missions is still active (409); complete or abort it first.
    - A completion report must say how many were rescued (0 allowed).
    - A finished mission keeps its history but no longer shows the team the incident's reports.
    - `/field`: shows the incident status and each report's situation; a card changed elsewhere pauses its button for 3 s with a notice; the note resets after saving; loading and "could not refresh" states.
    - `/ops`: the open incident refreshes every 5 s; the request form resets.
    - Mission writes take the write lock up front (`.immediate()`); a missing actor is 403, never a crash; the database protects the requester's name and organisation too; a mission step bumps the incident's `updated_at`.
  - **Known debt:** a responder probing another team's mission id gets 403 rather than 404 (ids are random UUIDs, low risk); no automated test of the `/field` HTML shell; no two-process mission test.
  - **Owner decision (7 Nov, Plan v9):** an incident whose only missions were aborted stays `in_response`; fixed first in S8.
- [x] **S7 Citizen flow (built 4 Nov).** As the old S7 below.
  **Built, awaiting browser confirmation.**
  - **Owner decisions (4 Nov):**
    - The status uses the SPEC §5 web lines; the locked chip text stays unchanged and unused on the web.
    - `/ops` gets a "Mark report as seen" button.
    - The citizen screen no longer shows the AI assessment's progress.
  - **`/report`:**
    - The 999 box comes first: 999 is Bangladesh's free National Emergency Service (police, fire service, ambulance); QuakeShield does not call it and does not replace it.
    - One tap "Report an emergency here": the tap is the location consent for that one report. If no location is given, the page says so and offers the map. Nothing is collected before a tap.
    - Or the short form: map tap, pin the centre, or "Use my location"; what you see, type, people.
    - "Your reports on this phone" lists the status of each report, read from the phone's own copy.
  - **Delivery:**
    - Every report is saved in the phone's queue first (`queue.ts`); the sync loop (`sync.ts`) takes it to `POST /api/report` while the page is open and online, and also on the browser's `online` event.
    - `navigator.storage.persist()` is asked once; the page says browsers can clear saved data.
    - A 429 or a 5xx stays queued; a 400/422 is kept on the phone with the reason and a "Try again" (D1).
  - **Status lines** (`citizenStatus()` in `report-view.ts`, ADR 0003): saved on this phone / sending / received at HH:MM / a coordinator has seen it / refused with the reason. "Received" needs a valid receipt time; anything odd shows as still on the phone (N4).
  - **Server:** `POST /api/report` schedules the after-response assessment, like `/api/submit`; its answer is still the locked receipt. The incident view gains each report's `state`.
  - **Removed:** the sync loop's pull of the retired `/api/hazards`; the citizen's AI progress line (`aiView`).
  - **Tests:** `report-assess.test.ts` (3), `citizenStatus` (5), sync: never asks for hazards, a 429 stays pending; the incident view shows acknowledged. Tests defer after-response work by default (`src/test-setup.ts`), as `after()` does in production.
  - **Also changed:** "How many people" defaults to "Not sure" (no count is sent), so a citizen's count is only ever one they chose. The page title is "Report an emergency".
  - **Browser** (production build, 390 and 1280 px):
    - no location request before a tap; one tap saved a report that the server received;
    - location refused: the page said so, nothing was saved, and the map plus a note worked;
    - server stopped while the page was open: "Saved on this phone…" for 8 s; after a restart it became "Received…"; reopening the page showed the same single report;
    - a coordinator's "Mark report as seen" turned the citizen's line to "A coordinator has seen your report";
    - as a citizen, every `/api/ops/*` call gave 401, another report's status 404, `/api/hazards` 410, and `/ops` and `/field` asked for a sign-in;
    - no horizontal scroll.
    The browser tool's own offline switch closed the page in this run, so the network cut was tested by stopping the server.
  - **Changed by the independent review (Standards and Spec):**
    - one `scheduleAssessment()` shared by `/api/report` and `/api/submit`;
    - the sync loop never starts after the page has gone, and "Sending…" shows only while online;
    - one screen-reader live region for the newest report instead of one per row;
    - the acknowledged line carries no time;
    - a one-tap save failure shows by its button;
    - leftover hazard code removed from the sync test.
  - **Known debt and limits:**
    - The page itself is not cached for offline: a report saved offline waits on the phone, but `/report` cannot be opened without a connection (the service-worker offline pack is roadmap, DECISIONS).
    - New citizen strings are English only (Bangla pending, as for all UI strings).
    - `GET /api/status/:id` still returns `assessment_status`, which the citizen page no longer uses.
    - `/api/submit` has no page using it now.
    - The two-process verify test failure: root cause found and fixed in S7.1.
  - **Owner decisions needed:**
    - Both decided in S7.1: "Remove from this phone" for received reports, and the hazard-list removal approved.
- [x] **S7.1 Citizen privacy, queue cleanup, reliability (built 4 Nov).** Owner-approved follow-up to S7.
  **Built, awaiting browser confirmation.**
  - **Remove from this phone:** a button on reports the server has received (or a coordinator has seen), with a confirmation that says the report stays on the QuakeShield server. `queue.removeReceived()` refuses queued and refused reports, in one transaction, and never touches the network. A sync answer for a removed report brings nothing back.
  - **Hazard list removed from the phone:** IndexedDB version 2 drops the `hazards` store and its methods; reports, their states and meta survive the upgrade (tested from a version-1 database). Kept: hazard reports, `/api/ops/hazards`, the map's hazard layers, `router.ts`, and `gateway_last_seen`.
  - **Wording:** unchanged; SPEC §5's line is the approved one (DECISIONS, 4 Nov).
  - **Flaky two-process test, root cause:** every process opening the database dropped and recreated the missions trigger (added in S6). Two processes starting together could interleave, and one failed with "trigger already exists": a 503 logged as `SQLITE_ERROR`. Reproduced once in 6 parallel runs. Fix: the trigger is created `if not exists`, and an outdated one is replaced once in a single write-locked transaction, so opening an up-to-date file changes no schema (`db.schema7.test.ts`). After the fix: 12 parallel runs of the two-process file, all green. A new 8-process start-up test was added.
  - **Changed by the independent review (Standards and Spec):**
    - The IndexedDB `blocking` handler was removed. It closed the open page's database when another tab upgraded it, so the next save would wrongly say storage is blocked.
    - One `onServer()` rule is shared by the queue and the page.
    - Removal says which failure happened ("it changed or is already gone" vs "storage did not respond").
    - A double tap is guarded with a ref, and the buttons come back even if the refresh fails.
    - Focus returns to "Remove from this phone" after "Keep it", and the notice region is always present so screen readers announce it.
  - **Known limit:** while a newer page upgrades the phone database, it waits for older tabs of the site to close. This only happens once, when a version changes.
- S8, S10 and S11 moved to Plan v9 above. **S9 AI v2** (kept here for its scope; date in Plan v9): coordinator-requested deeper analysis; disaster-level and rescue-coordination intelligence (advisory); real provider for synthetic, labelled data only, with mock fallback, caching and rate limits; flood and cyclone examples. Needs an API key, or it ships on the mock.

## Plan v7 (owner, 4 Nov 2026) — superseded by Plan v8 above; S0–S3 records kept
Spec: `docs/SPEC.md`. One ticket at a time, in order; each stops at its "Done when" for the owner's browser
confirmation on the production build. Submission **Thu 19 Nov 2026**; **freeze Tue 17 Nov 18:00**; Wed 18 contingency.
The plan v6 block below is history; AI-4 (built, never confirmed) is absorbed into S3 and S7, AI-5 into S5, AI-6 into S8, AI-8 into S10.
Open inputs: the second labeller for the eval set (needed before S5); owner availability on 7, 8, 14 and 15 Nov.

- [x] **S0 Approval applied.** Plan v7, `CLAUDE.md` (invariant 9, scope), this block, ADRs accepted, `docs/DECISIONS.md`; docs committed (4 Nov 2026).
- [ ] **S1 `access` (Fri 6 Nov).** Accounts (coordinator, field_responder), sessions, login page, `Actor` kinds incl. `SystemActor` and `AnonymousCitizen`, fictional simulated organisations, seeded users, `ALLOWED_ORIGINS`, login backoff.
  Done when: tests for login ok / invalid / backoff, CSRF 403, token rotation, disabled user refused; in the browser a coordinator and a responder log in from two profiles and a wrong password is refused.
  **Built 4 Nov 2026, awaiting browser confirmation.**
  - Code: `src/lib/access.ts` (Actor kinds incl. `SYSTEM`/`CITIZEN`, scrypt, sessions stored as SHA-256, backoff per (username, IP), `ALLOWED_ORIGINS`), `users`/`sessions` tables (additive in `db.ts`, folded into schema 7 in S2), `GET`/`POST`/`DELETE /api/session`, `/login`, `src/lib/seed-users.ts` + `npm run users` (passwords from `.env.local`).
  - Tests: `access.test.ts`, `api/session.test.ts`, `seed-users.test.ts`.
  - Known limits:
    - Route handlers cannot see the client address, so the backoff is per username unless `TRUST_PROXY=1` behind a real proxy.
    - Expired session rows are not swept yet.
    - No data route uses the session yet (S2/S3); the PIN routes stay until S3.
- [ ] **S2 Fresh schema 7 + `incidents` (Sat 7 – Sun 8 Nov; Mon 9 buffer).** Incidents, links, both transition tables, reopen and merged rules, append-only timeline, verification with person + organisation, coordinator priority.
  Done when: N1 matrix, N2 snapshots and every transition and 409 are tested; in the browser two reports about one building are linked, unlinked (new incident) and relinked, and the timeline shows names.
  **Built 4 Nov 2026, awaiting browser confirmation.**
  - Schema 7 is fresh (ADR 0005). `reports.review_status` and `incident_events` are gone. New: `incidents`, `report_links`, and one append-only `events` table; report events follow their report through links. `report_events` is now append-only too.
  - `src/lib/incidents.ts`: open per report (same transaction as the save), link/unlink (unlink → new incident, emptied → `merged`, finished target → reopened and flagged), verify (what + how), dismiss/resolve/close, coordinator priority, view and list. Every write checks the `Actor` and every precondition (409).
  - `/api/ops/incidents*` and `/api/ops/reports/:id/unlink` (session + Origin check), and a minimal `/ops` page (client-fetched shell).
  - Retired early, because their tables are gone: T1 `review.ts` and the T2 `/api/incidents/:id/review` route, with their tests.
  - Tests: `incidents.test.ts`, `api/ops.test.ts`, `db.schema7.test.ts`; the existing submit, assess, auto-assess and two-process tests updated to the new history.
  - Still open:
    - the "refuse a link that would orphan missions or observations" rule lands with missions in S6;
    - the public `/api/incidents*` feed and the PIN routes stayed until S3 (now retired);
    - local demo databases from schema 6 must be moved aside (kept, not deleted).
- [x] **S3 Route dispositions and privacy (built 4 Nov).** SPEC §3 for every route, `/api/ops/*`, status route gains `assessment_status`, `/report` polls it, route-inventory test.
  Done when: the route inventory passes (N3); an anonymous browser gets nothing by URL or API; `/report` still shows its progress.
  **Built 4 Nov 2026, awaiting browser confirmation.** Full record: `docs/CLEANUP-2026-11-04.md`.
  - Retired routes answer 410 Gone: `/api/reports`, `/api/verify`, `/api/alert`, `/api/assess`, `/api/incidents*`, public `/api/hazards`.
  - Verify and hazards moved to `/api/ops/*`; `applyVerify` and `listHazards` take an `Actor`, and each report state change is written to the history with the coordinator's name.
  - Citizen answers: `/api/submit` returns `{receipt, assessment_status}`; `/api/status/:id` adds `assessment_status`.
  - `/report` polls the status route and shows no AI content; `/` redirects to `/report`, `/incidents` to `/ops`.
  - Removed: the old workspace, the PWA install files, `auth.ts`, `report-feed.ts`, `assess-wire.ts`, dead filter code, 119 unused strings, and the `VERIFIER_PIN` and `GROQ_*` env keys.
  - Tests: `route-inventory.test.ts` (new) checks every route and every citizen answer field. Twelve suites were moved off the PIN; each retired case has a `// S3:` note.
  - Owner decisions open:
    - `locate_requested_at` is still in the locked status answer (always null);
    - the locked chip texts still say "verifier";
    - unused report columns;
    - `router.ts`, `facilities.json` and `simulated.ts` are deferred.
- [ ] **S4 People counts and conflicts (Wed 11 Nov).** Stored buckets as sourced values, side by side, conflicts, AI-suggested vs coordinator priority.
  Done when: tests prove no derived count is rendered and a conflict keeps the more urgent suggested priority; the panel shows "2–5 possibly trapped (report R1) · 1 (report R2) · conflict".
- [ ] **S5 `intelligence` (Thu 12 Nov).** `uncertainty` + `summary`, hedge-aware mock, link and priority suggestions with accept/reject, N5 import rule, own-text evidence check, startup sweep, 30-item eval (frozen before mock changes).
  Done when: hedge, import-scan, accept/reject and restart-sweep tests pass; `npm run eval` writes `docs/eval.md`; the browser shows "Why this assessment?" with one suggestion accepted and one rejected.
- [ ] **S6 `missions` + `/field` (Fri 13 Nov).** Simulated teams, mission transition table, own-team rule, observations, rescued counts as sourced values, bare `/field` list.
  Done when: N1 matrix (another team denied), stale 409 and "completion never resolves" are tested; in the browser the coordinator requests a SIMULATED team, the responder sets on_site and reports "2 rescued", and the panel shows the sources side by side.
- [ ] **S7 Citizen flow (Sat 14 Nov).** SOS one-tap + detailed, location consent, the 999 line, offline queue to `/api/report`, display mapping, retryable 429.
  Done when: mapping and receipt tests pass and a queued report gets an assessment; with the network cut the screen says "Saved on this phone…" and "Received…" only after reconnecting.
- [ ] **S8 `/ops` command view (Sun 15 – Mon 16 Nov).** Map-first view evolved from `/incidents`: list, map, panel (people, conflicts, Why, suggestions, missions, timeline), layers.
  Done when: the whole story runs from one screen at 1280 px, keyboard reachable, AI elements labelled AI, every human decision shows name and organisation, no A–D letters.
- [ ] **S10 Proof and freeze (Tue 17 Nov).** Scripted end-to-end run with two browser profiles, simulated AI failure, N1–N6 checks, screenshots in `docs/test-log.md`, README.
  Done when: the run is recorded and `npm run check` is green by 18:00.
- Cut line if late: S9 grid (not scheduled) → S5 suggestions → S6 observation text → S7 one-tap SOS. Never cut S1, S2, S3, S6 lifecycle, S7 N4 wording, S10.

## AI triage first (plan v6, 4 Nov 2026) — superseded by plan v7 above
Order: AI-3b (accepted 4 Nov) → AI-4 → AI-5 → AI-6 → AI-8. Then, as an isolated task, a real provider. W4–W8 are parked
as roadmap; `/quakes` and `/quakes/[id]` (W2, W3) stay as supporting context and must not regress.
- [x] **AI-3b Automatic assessment after the save.** Accepted by the project owner 4 Nov 2026 (commit 5bde32b).
- [ ] **AI-4 Report experience.** `/report`: simple under stress, Bangla / English / mixed text, location, category; progress → saved receipt → assessment pending → complete / unclassified / unavailable, always with the human-review line; accessible errors; no PIN, no SOS.
  Done when: the states render in the production build at 390 and 1280 px, keyboard-only submit works, and a duplicate tap is the same report.
  **Built 4 Nov 2026, awaiting browser confirmation.** Fixed: the page no longer says "Report saved" before the server has answered (the old 600 ms timer); the language dropdown is gone, `lang` is read from the text (`detectLang`, any Bangla letter makes mixed text `bn`); web wording replaces "gateway" ("Saved on the QuakeShield server at HH:MM", retry message); "Pin the centre of the map" gives keyboard users a location without GPS; MapLibre zoom buttons get the focus ring. Checked on the production build: keyboard-only submit without GPS, double Enter = one POST, simulated network failure then retry = same id, validation moves focus to the first problem, 390 and 1280 px. Tests: `report-view.test.ts`.
- [ ] **AI-5 Incident intelligence.** `IncidentAssessment` gains `uncertainty: string[]` and `summary: string` (validator, unsafe screen, prompt `triage-v2`, schema 7 in-place migration). Hedge-aware deterministic mock (maybe / not sure / মনে হয় / জানি না / কিনা lower confidence and become uncertainty; evidence keeps the whole clause; a second incident type is noted). "Why this assessment?" panel. Related-report suggestions show distance, time apart, shared type and wording, and "review before linking". Human review: T3 passphrase, T4 controls, AI and human visibly separate.
- [ ] **AI-6 Map for triage.** Priority markers with letters, unverified and human-reviewed labels, map-list selection sync, filters; no safe-area claim; routing stays deterministic.
- [ ] **AI-8 Judge-ready browser proof.** Messy Bangla/mixed report → saved → assessed → evidence, uncertainty, missing info, related suggestion → map → human review → a simulated AI failure falls back. Screenshots into `docs/test-log.md`.

## Pivot overrides, 3 Nov 2026 (plan §1b) — these win over the lines below
The project is a laptop simulation (`/demo`), not real phones.
- Every "Done when" that says "on a real phone", "over the hotspot", "airplane mode", "force-close", "reboot" or "PCAPdroid" is checked instead **in the `/demo` page on the laptop**, using the simulated network switch. Say "simulated" in test-log, never "works offline on a phone".
- Spikes S1, S2, S3 are **not applicable** (roadmap). The ward bbox, facilities and exits are still needed, chosen and verified from OpenStreetMap at the desk.
- **T05** shrinks to: build the PMTiles pack and local glyphs, serve them from `public/map`, so the map renders with the laptop's network unplugged. No service-worker offline pack, no Download button as a deliverable.
- **T19** (local model) is cut from the demo path. Roadmap unless the team lead asks.
- **Backend first (team lead, 3 Nov 2026).** Top priority is a strong, readable, well-tested backend; the UI/UX is built later by another part of the team. Until told otherwise, work in this order, each as plain modules with tests and no new screens: the logic halves of T06 (`queue.ts`, device id, save) and T07 (`sync.ts`, `gatewayFetch()` seam), then T09 and T10 (graph and router), T16 and T17 (gateway fields and beacon), T18's gateway side, T20 (seed script). Screen work (`/sos`, `/mine`, `/report`, `/dashboard`, `/demo`, T08, T12 polish) is left for the UI team on top of these modules; its Done-whens are not part of backend acceptance. Each module gets a header comment saying what it owns, what it must not do, and how to extend it.
- T07's `sync()` uses one `gatewayFetch()` seam so the demo can simulate a dead radio (T21).
- Work order after Gate 1 is in plan §1b and this file; dates are proposed only.

## Before T01 (by hand, not Claude Code)
- [ ] Spike S1: Chrome flag set on 2 test phones; service worker registers, geolocation prompts, `crypto.randomUUID()` works. Record phone model, Android and Chrome versions in `docs/test-log.md`.
- [ ] Spike S2: gateway device chosen (spare Android hotspot / laptop + loopback / travel router). Record hotspot IP and walk-away range.
- [ ] Spike S3: airplane mode + Wi-Fi on, joined to the gateway for 10 min, stays connected.
- [ ] Ward chosen by walking it. `data/ward.json` has name, bbox (west, south, east, north), OSM extract date.
- [ ] `data/facilities.json`: 3 hospitals + 2 open spaces, each with lat, lon, phone, verified_by, verified_on. Exits are added in T14.
- [ ] Names filled in for the four roles in `docs/MASTER-PLAN-v3.md` §7.

## Gate 1: offline core, by Sun 2 Nov

- [x] **T01 Scaffold.** (accepted by the team lead, 2 Nov 2026; recorded 3 Nov, D7) `create-next-app` with TypeScript, App Router, Tailwind, src dir. Install pinned deps (CLAUDE.md). `next.config.ts` with serwist and `serverExternalPackages`. Folder layout per CLAUDE.md. `public/manifest.json`. `.env.example` with `VERIFIER_PIN=` and `GROQ_API_KEY=` placeholders.
  Done when: `npm run build` succeeds; `npm start` serves `/`; `GET /api/hazards` returns `{"as_of": "...", "hazards": []}`.

- [ ] **T02 State machine.** `src/lib/state.ts` exporting `transition(current: State, event: Event): State` that throws on any illegal move, plus `src/lib/strings.ts` with the five chip texts (saved, gateway, acknowledged, confirmed, cleared) in bn and en exactly as plan §4. Vitest file covering every legal transition and every illegal one (including backwards).
  Done when: `npm test` green; the test file lists every illegal state/event pair (11, since `clear` is legal from `gateway` and from `confirmed`) plus unknown runtime inputs. *Amended 2 Nov 2026 on the team lead's decision (docs/DECISIONS.md); it said "at least 12 illegal transitions".*

- [ ] **T03 Gateway API.** `src/lib/db.ts` (better-sqlite3, WAL, schema from plan §4 with `state`, `received_at`, `cleared_reason`). Routes: `POST /api/report` (validate, insert once, repeat id returns original receipt, 400 with reason on bad body, never 500), `GET /api/status/[id]`, `GET /api/hazards` (one row per edge, strongest state, cleared omitted), `GET /api/reports` (PIN header), `POST /api/verify/[id]` (PIN, body `{state, reason?}`, uses `transition()` server-side, rejects illegal). All `force-dynamic`.
  Done when: the four curls in plan §4 behave; 10 POSTs with one id → 1 row and 10 byte-identical receipts; malformed body → 400; wrong PIN → 401.

- [ ] **T04 Map page.** `src/app/page.tsx` client component: MapLibre with pmtiles protocol, style `/public/map/style.json` (local glyphs), center on ward bbox. GPS via `watchPosition` with `enableHighAccuracy`; blue dot + accuracy circle always; banner when accuracy > 100 m; long-press drops a manual pin. Bottom bar: SOS / Report / Route buttons (Report and Route can be stubs).
  Done when: map, roads and English labels render on a phone over the hotspot; GPS dot and circle appear outdoors.

- [ ] **T05 Offline pack.** `src/app/sw.ts` with serwist: precache app shell, `/map/style.json`, `/map/ward.pmtiles`, glyph files, `/graph.json`, `/facilities.json`; range-request handling for the pmtiles file; `/api/*` NetworkOnly. A "Download offline pack" button with a progress bar and an "Offline ready" indicator stored in IndexedDB meta. Map build date shown on screen.
  Done when: tap Download on the hotspot → airplane mode → force-close → reopen from home screen → map in < 3 s; PCAPdroid shows 0 outbound packets. If this takes more than one session, fall back to GeoJSON layers (plan B4) and note it in test-log.

- [ ] **T06 IndexedDB + one-tap SOS.** `src/lib/queue.ts` with stores `reports`, `hazards`, `meta` (idb). `device_id` = `crypto.randomUUID()` on first run. `/sos`: one large button that immediately saves `{id, kind:'sos', device_id, lat, lon, accuracy_m, location_source, people:'1', situation:'unknown', created_at, lang, app_version, state:'saved'}`. Optional second screen for people / situation / 140-char note. `/mine` lists this phone's reports with chips from `strings.ts`.
  Done when: SOS saved in < 10 s from app open; present with amber chip after force-close and after phone reboot.

- [ ] **T07 sync().** `src/lib/sync.ts`: (1) POST every `saved` report, set `gateway` only on `node === "gateway"` via `transition()`; (2) GET status for every `gateway` report; (3) GET hazards, replace store in one transaction, set `hazards_as_of` and `gateway_last_seen`. One sync at a time (lock), per-report try/catch, 5 s timeout, check `res.ok`. Run on load, on save, on focus, every 5 s while reachable, every 30 s otherwise, never while the tab is hidden. Freshness strip on the map page.
  Done when: 3 queued reports turn blue within 30 s of joining the hotspot; gateway off → chips unchanged, strip shows last-seen. **GATE 1 PASSED.**

## Tier 1 remainder, freeze Sat 8 Nov

- [ ] **T08 Hazard report.** `/report`: tap a road → nearest edge within 50 m highlighted (point-to-segment, `src/lib/geo.ts`) → choose Blocked or Flood → save as `kind:'hazard'` with `hazard_type` and `edge_id`. Local router treats own reported edges as ×3 immediately.
  Done when: report survives force-close and reaches the gateway; appears in `/api/hazards`.

- [ ] **T09 Routing graph script.** `data/graph.py` (osmnx pinned, `bbox=(west, south, east, north)`, `network_type='walk'`), one undirected edge per segment with id `min(u,v)-max(u,v)-key`, output `public/graph.json`. `npm run graph` wraps it. Prints bbox, node and edge counts.
  Extra (3 Nov, from the OpenRouteService review): copy the OSM tags `highway`, `surface`, `ford` and `incline` onto each edge in graph.json when present, unused by the router for now. Needs team lead OK before building.
  Done when: counts are sane for the ward; graph loads in the browser in < 1 s; a 20-node fixture `src/lib/__fixtures__/graph20.json` exists with hand-computed expected paths.

- [ ] **T10 Dijkstra + route screen.** `src/lib/router.ts`: `buildRouter(graph, hazards)` with confirmed excluded, reported ×3, cost = len_m / 1.2 × p. Route button → three nearest from `facilities.json` with verified date → user picks → draw path. Fixed line: "Suggested route based on reports up to HH:MM. No route is guaranteed safe." If null: "No route avoids confirmed hazards. Showing shortest path with hazards marked." in grey. Rebuild router on `hazards-updated` event and redraw if the active route touches a changed edge.
  Extra tests (3 Nov, from the OpenRouteService review; no new features):
  - `buildRouter` returns a typed result: path (edge ids), `len_m`, `walk_time_s` (without penalties), and the hazards touched with state and age; or `null` when no route avoids confirmed hazards.
  - A route that crosses a confirmed edge is never returned as the avoiding route.
  - An unknown hazard edge id is reported in the result, never silently skipped (ties to R12).
  - The cost multipliers (1, 3, excluded) live in one small function with its own test; automation cannot raise them beyond the contract.
  - Snapping a start or destination to the nearest graph node refuses a snap farther than a stated limit and says so, rather than guessing.
  Done when: fixture tests pass (shortest, changed after confirm, null when boxed in, one-way confirm blocks both directions); reroute on a second phone in < 500 ms after sync.

- [ ] **T11 Dashboard.** `/dashboard` client page: list newest first (SOS red, hazard amber), reuse map component with markers, status strip, 5 s poll of `/api/reports` with PIN from a prompt stored in sessionStorage. Buttons: Acknowledge (SOS), Confirm (hazard), Clear (hazard, requires one-word reason). Dashboard shows `created_at` and `received_at`; flags "phone clock ahead" if created > received + 5 min.
  Done when: phone report appears in < 5 s; Confirm changes `/api/hazards`; Clear removes the edge and the phone's route restores on next sync; wrong PIN → 401.

- [ ] **T12 Strings, help, freshness polish.** All survivor-facing text through `strings.ts` (bn default, en toggle, works offline). `/help` static page: what each chip means and does not mean; an SOS waits on the phone until a gateway is in range; a dead phone loses it, tell a neighbour. Bangla names for facilities as HTML markers.
  Done when: toggle works in airplane mode; a Bangla speaker has signed off every string in `docs/test-log.md`.

- [ ] **T13 Classifier.** **Replaced by the AI-triage tasks AI-1 to AI-8 below (team lead, 3 Nov 2026).** The old `{type, severity, landmark, confidence}` contract and `POST /api/classify` are not built. Invariant 6 (low confidence or failure is `unclassified`) is kept and enforced by `applyConfidenceFloor()`.

## Added 3 Nov 2026 (plan §1a), after T13, in this order
Tiers are dropped. Deadline 20 Nov (dates proposed in plan §1a, not final). Same rules: one task per session, test first, stop at Done-when.

- [ ] **T14 Exits as destinations.** Add the ward's exit and assembly points to `data/facilities.json` with `type: "exit"`, lat, lon, source, verified date. T10 route offers the three nearest of any type. Data and test only; no new routing code.
  Done when: an exit appears in the route list with its verified date; fixture test covers an exit being the nearest.

- [ ] **T15 Medical ID.** `/id` screen and a `profile` store in `src/lib/queue.ts`: name, blood group, age, gender, conditions and allergies, relatives' phones, likely hiding places, optional photo, social links. Opens offline. Shows a line saying anyone holding the phone can read it. Strings in bn and en via `strings.ts`.
  Done when: opens in airplane mode after force-close; a test proves no POST body contains anything except `name`, `blood_group`, `age`.

- [ ] **T16 Profile in SOS.** Plan §1a contract change: optional SOS-only `name`, `blood_group`, `age` in the validator, the DB (schema version 3, old file still refused), `/api/reports` and the dashboard. SOS copies them from the profile when present. `device_id` still not returned.
  Done when: curl SOS with the three fields is stored and returned by `/api/reports`; a hazard carrying them gets 400; byte-identical repeat receipts still hold.

- [ ] **T17 Locate beacon.** `POST /api/alert/:id` (PIN) writes `locate_requested_at` and an event row in one transaction; repeat changes nothing; `GET /api/status/:id` returns it; dashboard "Locate" button on an SOS. The phone, while open, plays a tone and shows "A responder asked this phone to make a sound." with a Stop button. `state.ts` not edited.
  Done when: wrong PIN gives 401; tone starts within one sync (5 s) with the app open; no UI text says "help is coming".

- [ ] **T18 AI triage and brief.** **Replaced by AI-5 (dashboard cards) and AI-7 (briefing) below (team lead, 3 Nov 2026).**

- [ ] **T19 Local model fallback.** Small model on the gateway for when there is no internet or key; confidence shown; keyword fallback if it fails. Dependency and model choice need the team lead's approval before install.
  Done when: internet cut and key removed, a Bangla note still gets a label or "unclassified"; nothing on the SOS path waits for it.

- [ ] **T20 Demo data.** `scripts/seed-demo.mjs` posts simulated SOS and hazard reports through the real API (no new dependency, Node fetch). Dashboard marks them SIMULATED. Saves demo output (screens and logs) for the video.
  Done when: a seeded run shows every demo row labelled on the dashboard and none on a survivor's phone chips.

- [ ] **T21 Demo shell.** `/demo`: two or three phone-shaped CSS frames (no new dependency), each an iframe of the real survivor routes with `?demo=1&phone=A|B|C`; the real `/dashboard` in a laptop frame with the demo PIN prefilled from the env; control bar with a per-phone network switch, a gateway on/off switch and a language toggle. `?phone=` namespaces the IndexedDB name and `device_id`. Permanent "SIMULATION" ribbon. `src/lib/offline-queue.ts` was deleted on 3 Nov (team lead); `src/lib/queue.ts` is the only phone store, so do not write another queue.
  Done when: two phones on one page keep separate queues and `device_id`s; switching a phone's network off leaves its chips unchanged; with `demo` absent the app behaves as before.

- [ ] **T22 Scenario.** `src/demo/scenario.ts`: typed steps, each a real action (API POST, switch flip, verifier action with the demo PIN, caption). Play / Pause / Step, deterministic, re-runnable. "Reset demo" deletes only rows whose `app_version` starts with `demo`. Recorded AI example outputs, each labelled "AI suggestion (recorded example)"; live results labelled "(live)". `scripts/seed-demo.mjs` for bulk demo data (no new dependency).
  Done when: the nine-step story in plan §1b runs end to end twice; reset leaves real rows untouched; with the network unplugged the map renders and AI shows "recorded example".

## Follow-ups from the T03 review (2 Nov 2026), not scheduled
Optional findings the team lead chose not to fix yet. Each needs a failing test first when picked up.
- [x] **R4** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/lib/reports.ts` clear fan-out: if the target hazard row had a null `edge_id`, nothing is updated but the route still answers 200 `cleared`. Unreachable through the API today (validation requires `edge_id`). Fix: throw if the target id was not updated. Test: insert a hazard with null `edge_id` directly, verify clear, expect a non-200 or the row updated.
- [x] **R5** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/lib/db.ts` runs `journal_mode = WAL` on an old-schema file before refusing it, so the file header is modified. Fix: read `user_version` before any pragma that writes. Test: after refusal, the old file's journal mode is unchanged.
- [x] **R6** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `/api/hazards`: no test asserts `hazard_type` comes from the newest report at the strongest state, or that `received_at` is the earliest at that state, with two reports on one edge. Test: blocked then flood, both received, row shows `flood` and the first report's `received_at`.
- [x] **R7** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/lib/http.ts` turns every unexpected throw, including programming bugs, into 503 `unavailable` with the error class logged. Acceptable under never-500, but it hides bugs as outages; add a distinct code or a counter once the dashboard exists.

Follow-ups from the T03 second review (2 Nov 2026, fresh session; verdict Approve, nothing accepted). Same rule: failing test first.
- [x] **R8** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/lib/validate.ts:61` accepts impossible calendar days: `2026-02-31T10:00:00Z` passes the regex and V8 `Date.parse` rolls it to 3 March, so the literal string is stored. Fix: compare the parsed date's `YYYY-MM-DD` back to the input. Test: that value is refused and the reason names `created_at`.
- [x] **R9** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/app/api/verify/[id]/route.ts`: the contract says PIN first, the code does it, but moving the PIN check after id validation leaves the suite green. Test: `POST /api/verify/not-a-uuid` with a wrong PIN and with no header both give 401, not 400.
- [x] **R10** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/lib/db.ts:126`: `synchronous = FULL` changed to `OFF` survives the suite, although the receipt's on-disk promise depends on it. Test: `pragma synchronous` reads 2 on a file database (like the `foreign_keys is on` test).
- [x] **R11** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `.env.example` ships `DB_PATH=gateway.db` under a comment that says to use an absolute path, and the README says to copy the file. Fix: an absolute placeholder. Test: `env-example.test.ts` asserts `DB_PATH` starts with `/`.
- [x] **R12** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/lib/validate.ts:84`: `edge_id: " "` is accepted. Contract question for the team lead: require a trimmed non-empty string now, or the `min-max-key` shape once T09 exists.
- [x] **R13** (accepted by the team lead 3 Nov as part of the backend-hardening work, D7) `src/lib/strings.ts:32` and `src/lib/validate.ts:28` hold identical `ISO_WITH_ZONE` regexes. Export one, import it in the other.
- R6 is confirmed real: mutations taking `hazard_type` from the oldest report, or `received_at` from the newest, both survive.

## Tier 3 — only if every box above is ticked by Thu 6 Nov, in this order
- [ ] T3a Install-time profile snapshot attached to SOS.
- [ ] T3b Dashboard situation brief, labelled AI-generated, linked to source rows.
- [ ] T3c Fire as point hazard with 50 m avoid radius (×4).
- [ ] T3d `/demo` page with a clearly labelled simulated gateway.

## Tests, Sun 9 – Mon 10 Nov (by hand, Claude Code only fixes failures)
- [ ] Run T1–T14 from plan §6 on real phones. Screenshots + numbers into `docs/test-log.md`.
- [ ] Score 150 sentences. Confusion table + macro-F1 into `docs/eval.md`.
- [ ] Raw screen recording of the full loop as backup.

## Deliverables, Tue 11 – Wed 12 Nov
- [ ] Video (two acts, ~2.5 min) exported.
- [ ] One-page summary results table filled from test-log.
- [ ] README: three-command run, demo script, test results, limitations, OSM attribution, license, video link.
- [ ] Submit Thu 13 Nov.

## AI-first web triage (team lead, 3 Nov 2026; replaces T13 and T18)
Direction: an AI-assisted incident-triage demonstration on the existing gateway, for a rescue coordinator reviewing scattered reports. AI does the ambiguous work (reading Bangla, English and mixed text, assessing, finding related reports, briefing); ordinary code keeps routes, state, validation, auth and idempotency. The AI never certifies safety, promises rescue or changes a report's state. Proposed doc changes: `docs/AMENDMENT-AI-TRIAGE.md`.
- [x] **AI-1 Contract.** `src/lib/assessment.ts`: types, validator, safe fallback, confidence floor, unsafe-claim screen. Built, 86 tests.
- [x] **AI-2 Provider boundary.** `src/lib/ai/`: interface, timeout and bounded retries, prompt builder, deterministic mock, off-by-default configuration. Built, 47 tests. **Real providers (Gemini, Groq) are NOT built.**
- [x] **AI-3 Assess endpoint.** `POST /api/assess/:id` (PIN), schema version 5 `assessments` table, once per report version, demo throttle. Built, 45 tests. Text only.
- [x] **AI-3b Automatic assessment on report creation** (after the receipt is returned, never before). Needs a spike: `after()` outside a request in tests.
  **Built 4 Nov 2026, awaiting browser confirmation.** `POST /api/submit` saves and answers at once with the receipt and `assessment.status: "pending"`; the assessment runs after the response through `next/server` `after()` behind one seam (`src/lib/after-response.ts`; tests hold and await the task). `src/lib/auto-assess.ts`: `autoAssess` (never throws; AI off, throttled and errors are recorded as `assessment_unavailable` with a code), a bounded catch-up of up to 2 missed reports per run, `assessmentState` (pending / ok / unavailable). `GET /api/incidents/:id` (read only); `assessment_status` and `assessment_failure` on every incident. `/report` shows saved -> preparing -> available / unclassified / unavailable, with the advisory line; `/incidents` says "being prepared". Tests: `auto-assess.test.ts` (16), `api/submit.test.ts`. Checked in `next start`: the task completes after the response. **Contract gaps for the next AI task:** `IncidentAssessment` has no `uncertainty` or `summary` field (uncertainty is carried by confidence and `missing_information`); reports cannot be edited, so only version 1 is ever assessed (storage keeps one row per version, tested). `POST /api/report` (phone path) does not schedule an assessment; the catch-up picks those reports up on the next submit.
- [x] **Slice 1 (3 Nov 2026, team lead brief)** PIN off the demo path; `POST /api/submit` (save, then mock assessment server-side), `GET /api/incidents`, `/report`, `/incidents` with detail panel, map markers by priority, SOS and Route buttons removed. Browser-checked on the production build. Covers the visible part of AI-4, AI-5 and AI-6; no briefing, no real provider.
- [x] **Slice 2 (3 Nov 2026, team lead brief)** design system (`design-system/quakeshield/`), `/incidents` map-first workspace (filters, clustering, hazard lines, legend, detail panel with progressive disclosure), `/report` rebuilt (map picker, validation, progress, report ID), `/` redirects to `/incidents`, hospital and fire-station map dots recoloured so red and orange mean priority only. Browser-checked at 1440, 1280, 900 and 390 px, dark and light, keyboard and reduced motion. Still open: real provider, briefing, routing screen, images.
- [x] **T1 Review state and timeline (3 Nov 2026)** schema 6, `incident_events` (append-only), `reports.review_status`, 5 -> 6 migration with backfill, system events from save and assessment, `src/lib/review.ts` with the transition rules. Tests: `review.test.ts`, `db.migration.test.ts`, kill-safety check in `two-process.test.ts`. Not yet: coordinator actions API (T2), passphrase (T3), UI (T4).
- [x] **T2 Coordinator actions API (4 Nov 2026)** `GET`/`POST /api/incidents/:id/review`. Actions `mark_reviewed`, `add_note`, `set_next_action`, `close` each append one event via `appendEvent`; 400 invalid, 404 unknown, 409 illegal transition. Report and stored assessment are never touched. Test: `api/incident-review.test.ts`. **No passphrase yet: T3 must land before this is exposed beyond the laptop demo.**
- [ ] **AI-4 Report screen** `/report` (form, saved state, assessment loading, result, fallback). UI team.
- [ ] **AI-5 Incidents dashboard** `/incidents`: AI incident cards, evidence, missing information, related-report suggestions (never auto-merged). Needs `GET /api/assessments` (PIN).
- [ ] **AI-6 Map** `/map`: markers by priority, "unverified" label, no safe-area claim; routing stays deterministic.
- [ ] **AI-7 Briefing** `/briefing`: source-linked summary cached by report-version hash, deterministic fallback.
- [ ] **AI-8 Browser proof**, and **AI-9 Real provider** (Gemini first; key only in `.env.local`; separate bounded image upload endpoint later).

## Decided by the team lead, 3 Nov 2026
- [ ] **D1 Permanent rejection.** A report POST answered 400 or 422 with the gateway's `{error, reason}` body is marked `requires_review` (derived `deliveryStatus()`, not a sixth state): kept, visible, left out of automatic sync, retried only by an explicit `retryAfterReview()`. Logic built in `queue.ts` and `sync.ts` with tests. Still needed: a screen that shows it and a Retry button (UI team), and label text for it in `strings.ts` (team lead, locked strings).

## Roadmap from the OpenRouteService review (3 Nov 2026), not scheduled, need team lead OK
Avoid steps and fords; wheelchair profile (incline, kerb, width; Dhaka tag coverage unchecked); turn-by-turn steps; alternative routes; reachable-area maps. Rejected: hosted or self-hosted OpenRouteService (breaks invariant 3), suitability scores, green/quiet preferences, multi-stop planner, elevation. Source repo is GPL-3.0: ideas only, no code copied.

## Public web version (team lead, 3 Nov 2026) — W1 to W7
Web only, online with offline as fallback, for the public. Design reference: Sismik (layout and ideas only). Proposal and open questions: `docs/AMENDMENT-PUBLIC-WEB.md`. W1 approved 3 Nov 2026.
- [x] **W1 Sign-off.** (approved by the team lead 3 Nov 2026; applied) Team lead answers the six open questions in `docs/AMENDMENT-PUBLIC-WEB.md`; then `CLAUDE.md`, the plan (v5 section) and `design-system/quakeshield/MASTER.md` are updated to match.
  Done when: the three files are edited and committed with the team lead's OK quoted in `docs/DECISIONS.md`.
- [ ] **W2 Earthquake feed + map/list.** `src/lib/quakes.ts` (parse and validate the USGS GeoJSON feed, test first with a recorded fixture), `GET /api/quakes` (server fetch, 5 s timeout, last good copy kept, answers with `source` and `fetched_at`), `/quakes` with a map/list toggle, magnitude filter and source + age shown.
  Done when: with the network on, the list shows the latest quakes with source and "updated HH:MM"; with the network off, it shows the last copy and its age, never "no earthquakes".
- [ ] **W3 Earthquake detail + statistics.** `/quakes/[id]`: magnitude, depth, time, distance from you, source link. Statistics: counts by magnitude band and by day for the last 14 days, plain SVG.
  Done when: detail and charts render from the fixture in tests and from the live feed in the browser.
  **Built 4 Nov 2026, awaiting the team lead's browser confirmation.** `src/lib/quake-stats.ts` (Dhaka-day and band counts, window ends at the copy's fetch time, `findQuake`), `trimToDays` + month feed (decision below), `/quakes/[id]` (`QuakeDetail.tsx`), Statistics view (`QuakeStatsView.tsx`), list rows link to the detail. Tests: `quake-stats.test.ts`, `quake-view.test.ts`, `quake-feed.test.ts`. Known gap: opening `/quakes/<id>` cold with no network fails, because the service worker precaches only built pages (a W7 item); with the page open, losing the network keeps the copy and shows the stale banner.
- [ ] **W4 Emergency screen.** `/emergency`: call 999 (`tel:`), "Open SMS with my location" (`sms:` link with GPS), quick status messages saved through the existing queue. Strings from `strings.ts` only.
  Done when: works with the network off; no banned word appears (`ui-strings.test.ts`).
- [ ] **W5 Assembly areas nearby.** `/places`: map and list of open spaces, hospitals and pharmacies from `public/facilities.json`, sorted by distance, with verified date. Blocked on real data by D6.
  Done when: distances sort correctly in a unit test; works offline.
- [ ] **W6 Public shell.** Bottom tab bar (Quakes, Places, Report, Emergency), `/` opens `/quakes`; `/incidents` stays reachable for coordinators.
  Done when: every tab works at 390 px and 1280 px, keyboard and screen reader checked.
- [ ] **W7 Browser proof.** Production build (`npm run build && npm start`), network on and off, screenshots into `docs/test-log.md`.
- [ ] **W8 "I'm trapped" signal.** (added 4 Nov 2026 at the team lead's request, after seeing the Sismik screenshots; no other Sismik extras were added: felt reports, 14-day replay, risk profile and custom alerts are not in scope) On `/emergency` (after W4). One button flashes the screen and plays a loud tone **only while the app is open**, with a Stop button, and saves a report through the existing queue. It says in plain words that it cannot work on a locked or dead phone. No new state; `src/lib/state.ts` is not edited. All text through `strings.ts`; none of the banned words, and nothing that promises anyone is coming.
  Done when: works with the network off in the browser; a test proves no banned word in its strings; the tone and flash stop on Stop; the saved report shows the normal `saved` chip.
