# QuakeShield test log

Record only what was actually run. Every row needs a date, a phone, and a screenshot filename.

## Test phones
| Phone | Model | Android | Chrome | Chrome flag set | Notes |
|---|---|---|---|---|---|
| P1 | | | | | |
| P2 | | | | | |

## Spike (by hand, before T01)
| # | Test | P1 | P2 | Notes / screenshot |
|---|---|---|---|---|
| S1 | SW registers, geolocation prompts, randomUUID works | | | |
| S2 | Gateway option chosen: ___ ; hotspot IP: ___ ; walk-away range: ___ m | | | |
| S3 | Airplane + Wi-Fi on, joined 10 min, stays connected | | | |
| S4 | PMTiles from cache offline with Range | | | |
| S5 | Bangla as tile label vs HTML marker (photo both) | | | |
| S6 | osmnx graph counts: nodes ___ edges ___ | | | |
| S7 | Two phones hit gateway at once, both < 5 s | | | |

## Acceptance tests (Sun 9 – Mon 10 Nov)
| # | Test | Target | Measured | Pass | Screenshot |
|---|---|---|---|---|---|
| T1 | Airplane cold start | map < 3 s, 0 packets | | | |
| T2 | SOS survives force-close + reboot | present, amber, save < 10 s | | | |
| T3 | 3 queued reports sync | all blue < 30 s | | | |
| T4 | 10 POSTs same id | 1 row, 10 identical receipts | | | |
| T5 | Kill gateway mid-sync | 0 lost, 0 dup | | | |
| T6 | Confirm → reroute; wrong PIN | < 500 ms; 401 | | | |
| T7 | Gateway off | chips unchanged, last-seen shown | | | |
| T8 | Confirm one direction | both excluded | | | |
| T9 | Confirmed + reported same edge | stays confirmed | | | |
| T10 | Walk test | farthest sync: ___ m, conditions: ___ | | | |
| T11 | Model key removed | all Tier 1 pass, "unclassified" | | | |
| T12 | Gateway runtime | ___ h on ___ (device) | | | |
| T13 | Malformed report in queue | others sync, 400 marked | | | |
| T14 | Clear a confirmed hazard | route restores, reason stored | | | |

## Automated checks (npm, no phone)
Run on the dev machine (Node 22.23). These are not the acceptance tests above.

| Date | Task | Command | Result |
|---|---|---|---|
| 1 Nov 2026 | T01 baseline | `npm test` / `npm run build` / `npm start` + curl | 2 tests pass; build ok; `GET /` 200; `GET /api/hazards` returns `{as_of, hazards: []}` |
| 2 Nov 2026 | T02 corrections | `npm test` | 86 passed, 0 failed, 0 todo (3 files) |
| 2 Nov 2026 | T02 corrections | `npx tsc --noEmit` | exit 0, no errors |
| 2 Nov 2026 | T02 corrections | `npm run build` | exit 0 |
| 2 Nov 2026 | T02 corrections | `npm run lint` | **FAILED, exit 1**: 1 error + 69 warnings, all in generated `public/sw.js` |
| 2 Nov 2026 | T02 corrections | lint baseline | Checked out T01 commit `7ebfad1` in a separate worktree, built it, ran `npm run lint`: also exit 1, same 70 problems (1 error, 69 warnings), all in generated `public/sw.js`. `sw.ts`, `next.config.ts`, `package.json` unchanged since T01. `npx eslint src vitest.config.mts next.config.ts` exits 0. `public/sw.js` was not edited and no check was suppressed |
| 2 Nov 2026 | T02 corrections | transition coverage | 4 legal, 4 repeats, 12 illegal = all 20 state/event pairs once; 24 unknown-runtime-value cases; 5 report-kind boundary-limitation tests (1 arity check + 4 accepted-without-kind/evidence cases) |

| 2 Nov 2026 | T03 | `npm test` | 209 passed, 0 failed, 0 todo (6 files); includes 86 from T01/T02 unchanged |
| 2 Nov 2026 | T03 | mutation check | 5 deliberate breaks (repeat id gets a fresh receipt; no report-kind check; confirmed does not beat received; no PIN check on verify; repeat verify overwrites the time) each failed 1 to 6 tests; code restored, 209 pass |
| 2 Nov 2026 | T03 | `npx tsc --noEmit` / `npm run build` | exit 0 / exit 0; all five `/api/*` routes built as dynamic |
| 2 Nov 2026 | T03 | `npm run lint` | **FAILED, exit 1**: same 70 problems (1 error, 69 warnings) in generated `public/sw.js` as at T01; `npx eslint src vitest.config.mts next.config.ts` exit 0 |
| 2 Nov 2026 | T03 | curl vs `npm run build && npm start -- -H 0.0.0.0 -p 3000` (scratch DB, inline PIN) | Plan's 4 curls: POST report 200 + receipt; status 200 `received`; hazards 1 row `received`; verify confirm 200, hazards then `confirmed`. Check A: 10 POSTs of one id, all HTTP 200, 1 distinct response body, 1 row in `/api/reports`. Check B: malformed JSON 400, invalid id 400, both with a reason. Check C: wrong PIN 401, missing PIN 401, report unchanged afterwards. Also seen: SOS acknowledge 200; confirm an SOS 422; clear with two words 400; clear with one word 200; confirm after clear 409; unknown id 404; cleared hazard absent from `/api/hazards` |
| 2 Nov 2026 | T03 | restart | Server stopped and started again on the same DB file (new PID): acknowledged and cleared states, the cleared reason and the original receipt were all intact. An earlier "restart" attempt was invalid because the old server was never stopped; it was redone |

| 2 Nov 2026 | Audit fixes, batch 1 | tests written first | 5 new test files, 58 failing for the expected reasons (e.g. an 8 MB endless body was pulled in full; `chipText` threw a TypeError on an unknown language; `resolveDbPath` and `checkJournalMode` did not exist) before any fix |
| 2 Nov 2026 | Audit fixes, batch 1 | `npm test` | 292 passed, 0 failed (11 files) |
| 2 Nov 2026 | Audit fixes, batch 1 | `tsc --noEmit` / `npm run build` | exit 0 / exit 0; the build did not create a `gateway.db` |
| 2 Nov 2026 | Audit fixes, batch 1 | `npm run lint` | **FAILED, exit 1**, unchanged: 70 problems in generated `public/sw.js` (batch 3); `eslint src` exit 0 |
| 2 Nov 2026 | Audit fixes, batch 1 | probes P1-P6 (production build, scratch DB) | P1: `change-me` PIN now 401 on reports and verify (was 200). P3: 120 MB chunked POST, 400, peak RSS 223,044 kB to 223,928 kB (was 223,840 to 654,388 kB). P4: 400. P6: no `device_id`. Startup log prints the absolute DB path. Unchanged, belongs to later batches: P2 405 has no `Allow` or `Cache-Control`; P5 clearing A leaves B listed and B cannot be cleared (409); no `report_events` table |

| 2 Nov 2026 | Audit fixes, batch 2 | tests written first | `state.test.ts` expected table updated by hand to the approved contract, then 22 tests failed for the expected reasons (`no such table: report_events`, `clear` answered 409, no `server_time`, edge kept after Clear) before any fix. Four older tests that encoded the old contract were changed, not deleted: key lists and the status body gained `server_time` (2 files), "clearing one report leaves the edge" became "Clear is per edge", "409 for clear before confirm" became "a received hazard can be cleared directly" |
| 2 Nov 2026 | Audit fixes, batch 2 | `npm test` | 312 passed, 0 failed (12 files) |
| 2 Nov 2026 | Audit fixes, batch 2 | mutation check | 4 breaks (Clear only touches the target; event rows never written; a failing event insert swallowed; `server_time` dropped from hazards) failed 6, 4, 3 and 3 tests; code restored, 312 pass |
| 2 Nov 2026 | Audit fixes, batch 2 | `tsc --noEmit` / `npm run build` | exit 0 / exit 0; no `gateway.db` created by the build |
| 2 Nov 2026 | Audit fixes, batch 2 | `npm run lint` | **FAILED, exit 1**, unchanged: 70 problems in generated `public/sw.js` (batch 3); `eslint src` exit 0 |
| 2 Nov 2026 | Audit fixes, batch 2 | probes P1-P6 | P1 401 and P3 400 with peak RSS +0.6 MB, as in batch 1. P5: confirm A, clear A: `/api/hazards` is `[]`, clear B answers 200. P6: `report_events` has 5 rows (A: gateway_receipt, confirm, clear; B: gateway_receipt, clear), no `device_id` in `/api/reports`. P2 unchanged (batch 3) |

| 2 Nov 2026 | Audit fixes, batch 3 | tests written first | 4 new test files (pinned versions, `isApiPath`, manifest icons, 405 responses): 38 failing tests, the `api-path` module missing, and `npm run lint` at exit 1, before any fix |
| 2 Nov 2026 | Audit fixes, batch 3 | defect found while probing | After adding 405 handlers, a live `OPTIONS` listed all seven methods as allowed (Next.js's automatic answer). 5 tests written to fail, then explicit `OPTIONS` handlers added; live `OPTIONS` now answers 204 with the true `Allow` and `no-store` |
| 2 Nov 2026 | Audit fixes, batch 3 | `npm test` | 375 passed, 0 failed (16 files) |
| 2 Nov 2026 | Audit fixes, batch 3 | mutation check | 3 breaks (matcher without bare `/api`; one DELETE 405 handler removed; one pin back to `^`) failed 2, 1 and 4 tests; code restored, 370 then 375 pass |
| 2 Nov 2026 | Audit fixes, batch 3 | `tsc --noEmit` / `npm run build` | exit 0 / exit 0; no `gateway.db` created by the build |
| 2 Nov 2026 | Audit fixes, batch 3 | `npm run lint` | **exit 0**. `public/sw.js` is now ignored (no check suppressed elsewhere; `eslint src` was already clean) |
| 2 Nov 2026 | Audit fixes, batch 3 | lockfile | All 13 stack packages: lock resolved version equals the pinned version. `npm ci --dry-run` exit 0. `npm install --package-lock-only --offline` exit 1 (no network metadata), so a full re-sync was not run |
| 2 Nov 2026 | Audit fixes, batch 3 | built `public/sw.js` | Contains `"/api"===t\|\|t.startsWith("/api/")` wired to `NetworkOnly`. 23 precache entries: none is `/api` or under `/api/`; 5 are static chunks with "api" in the path; both icons are precached |
| 2 Nov 2026 | Audit fixes, batch 3 | probes P1-P6 and live OPTIONS | P1 401 (was 200). P2 every 405 has `allow` and `cache-control: no-store`; the unknown-path 404 is still HTML. P3 120 MB chunked POST: 400, peak RSS 223,288 to 223,568 kB. P4 400. P5 Clear empties the edge and B answers 200. P6 5 event rows, no `device_id`. OPTIONS 204 with the true `Allow` on all 5 routes |

| 2 Nov 2026 | Review fix 1 | defect record | Batch 1 (`6f02f89`) emptied `.env.example`: the edit opened the file for writing before reading it. The batch report claimed a PIN note had been added; the `cat` in that same step printed nothing and was not noticed. Found by the T03 review (finding 1). Restored: six placeholder lines plus the PIN and `DB_PATH` notes. New test `src/lib/env-example.test.ts`: 7 of 8 failed on the empty file, 8 of 8 pass after the restore |
| 2 Nov 2026 | T03 second review (fresh session, review only) | `npm run check` | exit 0: `tsc`, lint, 385 tests in 18 files, `next build`, `check-sw` ok (23 precache entries, none under `/api`). No `gateway.db` created by the build |
| 2 Nov 2026 | T03 second review | blocking finding 1 re-proved | `.env.example` truncated to empty: 7 of 8 tests in `env-example.test.ts` fail. Restored, tree clean |
| 2 Nov 2026 | T03 second review | blocking finding 2 re-proved | `/api` matcher and its import deleted from `sw.ts`: `npm run build` exit 1, `[check-sw] FAIL: the /api matcher is missing`. Restored from backup, `git status` empty, clean rebuild exit 0 |
| 2 Nov 2026 | T03 second review | blocking finding 3 re-checked | TASKS.md T02 wording matches `state.test.ts:83` (11 illegal pairs, all 20 pairs once, unknown inputs for both arguments). The only `state.ts` change in `87d3487..HEAD` is clear-from-gateway |
| 2 Nov 2026 | T03 second review | mutation pass | 55 single-condition mutations across 11 files, each backed up, tested, restored, tree checked: 42 caught, 2 equivalent, 11 survived. Survivors recorded as TASKS.md R8-R13 and as the R6 confirmation; the rest are minor (Retry-After, errorCode fallback, receipt NOT NULL, instrumentation runtime guard, array-body reason, 400 error-code value) |
| 2 Nov 2026 | T03 second review | plan's 4 curls + checks A-C (production build, scratch DB, inline PIN) | All four curls per contract; A: 10 POSTs, 10 identical 200 receipts, 1 row; B: 400 `body: not valid JSON`; C: 401 wrong and missing PIN. Extra: bad id + wrong PIN 401 (PIN first); 17 KB chunked body without Content-Length 400 `larger than 16 KB`; GET `/api/report` 405 with `allow` and `no-store`; `/api/reports` rows carry no `device_id`. Server stopped; note that killing `npm start` leaves the `next-server` child alive, kill it by PID |
| 2 Nov 2026 | T03 second review | security review (`/security-review`, read-only) | No HIGH or MEDIUM findings. Ruled out: SQL injection (all binds), body validation and key whitelisting, PIN fail-closed and header-only, CSRF on PIN routes (custom header forces preflight), log contents, secrets in bundle or git, path handling, service worker, XSS (no HTML in range). Notes for later: `edge_id` accepts any Unicode; `note`/`edge_id` will be rendered by T11 |

| 3 Nov 2026 | T04 prep | ward shortlist | Overpass queries over the Dhaka core (443 hospital, 262 clinic, 1193 open-space elements; the assembly-point query failed three times at capacity), scored 1.5 x 1.7 km cells: 41 met 3 hospitals + 2 open spaces; walk-network quality (osmnx) scored for 5 of the top 10 before Overpass refused the rest. Team lead chose Shyamoli from a shortlist of three |
| 3 Nov 2026 | T04 prep | `npm run map` | Geofabrik bangladesh-latest (356 MB, OSM data 2026-11-01T17:13:56Z) cut to data/ward.osm.pbf (240 KB). Filter kept buildings 4533, roads 435, pois 122, green 37, water 11, places 8. Pack 295 KB, 31 tiles z13-16, biggest tile 44 KB, `pmtiles verify` ok; z16 holds 5117 buildings, 605 road segments, 123 POIs |
| 3 Nov 2026 | T04 prep | defect found and isolated | First pack was 11 KB. Not the clip or drop flags (same size without them). Stripping the per-feature `tippecanoe` member gave 303 KB; keeping only `layer` gave full counts; keeping only `minzoom` collapsed to one feature per layer per tile. tippecanoe 2.49 quirk; fix: no per-feature minzoom, buildings hidden below z15 by the style |
| 3 Nov 2026 | T04 prep | glyphs | Sparse clone of openmaptiles/fonts matched nothing (its folders are named "Klokantech Noto Sans Regular"); fell back to demotiles.maplibre.org, 256 ranges = 34 MB, trimmed to ranges 0-1023 = 388 KB because labels are forced ASCII |
| 3 Nov 2026 | T04 prep | `npm test` / `tsc --noEmit` | 409 pass (20 files) / exit 0. Not yet verified: the map rendering in a browser (that is T04's Done-when) |

| 3 Nov 2026 | T04 | tests written first | `location.test.ts` and `ui-strings.test.ts` failed (modules missing), then 17 pass. Worker test and the new check-sw rule (no `/map/` URL precached) failed first, then pass |
| 3 Nov 2026 | T04 | browser, Chromium headless, 390 x 780, simulated GPS (pivot: laptop, not a phone) | Map renders from the local pack: roads, water, parks, hospital dots, English labels (Shyamoli, Mohammadpur, Humayun Road). 0 console errors, 0 failed requests, 0 requests leaving localhost; worker loaded; 5 pmtiles Range reads; only glyph range 0-255 requested. ±45 m: dot and circle, no banner (`docs/screenshots/t04-fix45.png`, `t04-B-45m-zoomed.png`). ±250 m: banner "Location is approximate: about ±250 m" (`t04-C-250m.png`). Long-press 800 ms: pin and manual-pin banner; Remove clears it; a short click drops no pin (`t04-D-pin.png`). Permission refused: banner says so, long-press pin works (`t04-F-denied-pin.png`) |
| 3 Nov 2026 | T04 | defects found in the browser and fixed | (1) "Worker failed to load": maplibre-gl 6 derives its worker URL from import.meta.url, not http after bundling; fixed with a served copy and setWorkerUrl. (2) pmtiles "no content-length / byte serving": the service worker had precached `ward.pmtiles` and answered a Range request with the whole file (200, 295,419 bytes); fixed by precaching top-level public files and icons only. (3) Map container collapsed to zero height: maplibre-gl.css `position: relative` overrode the Tailwind class; fixed with an inline style. (4) Attribution sat over the Route button; the map now has its own area above the bar. (5) Banner sat under the zoom buttons; moved |
| 3 Nov 2026 | T04 | **open, intermittent** | Twice early on, a long-press placed no pin although the canvas received mousedown and mouseup. Not reproduced in 17 attempts since (5 with temporary instrumentation, 12 on the real build, including the exact failing sequence). A main-thread-lag hypothesis was tested and disproved. Cause unknown; not fixed. Re-check on a real touch device when phones are back in scope |
| 3 Nov 2026 | T04 | `npm run check` | exit 0: 430 tests (23 files), build ok, check-sw "28 precache entries, none under /api or /map". Lint: 0 errors; the 2 warnings are in the teammate's `offline-queue.ts` |
| 3 Nov 2026 | T05 | map build date + no-internet render | New `map-build.ts` (3 tests) and `map_built` label; `npm run check` exit 0, 434 tests. Chromium 390x780 against `npm start` with every non-localhost request aborted: map loaded in 1.0 s, 0 external requests, 0 failed requests, 0 console errors, label "Map built 2026-11-02". Screenshot docs/screenshots/t05-offline-map.png. Not tested: a real phone, a physically unplugged network |
| 3 Nov 2026 | T06 logic | `queue.ts` | 22 new tests with fake-indexeddb 6.2.7 (new dev dependency, approved by the team lead): device id kept across reopen and different per ?phone=, save ignores caller id/state, survives reopen, never calls fetch, newest-first, receipt idempotent, no backward move, acknowledge for SOS only and confirm/clear for hazards only, concurrent applies, hazard list replaced whole or not at all, storage-blocked error. 4 mutations (skip transition, overwrite received_at, no hazard validation, trust caller id) each fail the tests. `npm run check` exit 0, 456 tests. Not tested in a real browser: the screens are not built |
| 3 Nov 2026 | T07 logic | `sync.ts` | 22 new tests against a fake gateway: 3 saved reports turn gateway; body has no state/received_at; retry is a byte-identical POST; network failure, wrong node, HTML 200, 500, wrong id, wrong state all leave `saved`; one failing report does not stop others; SOS ack, hazard confirmed then cleared, dismissed hazard; stale answers ignored; wrong kind ignored; hazard list replaced whole, bad body keeps old; gateway off keeps last-seen; single-flight lock; 5 s timeout and stop after two failures; loop 5 s / 30 s / never hidden / kick / focus / survives a throw. 7 mutations each fail the tests (one survived first, test strengthened). Not run: the Gate 1 browser check ("3 queued reports turn blue within 30 s", needs the screens) |
| 3 Nov 2026 | T09 | `npm run graph`, `graph.ts`, graph20 fixture | Built offline from `data/ward.osm.pbf` (osmium tags-filter, then osmnx 2.1.1 `graph_from_xml`, undirected, truncated to the ward box, largest connected component): 622 nodes, 856 edges, 54.6 km, 105 KB, rebuild identical apart from `built_at`. Matches the 618/851 desk check used to pick the ward. 17 new tests: parser rejects 9 kinds of bad graph; fixture has 20 nodes and 31 edges; six hand-computed paths (635, 634, 730, 642, 642, boxed in) verified as real walks with the stated cost; graph.json counts, all nodes inside the ward box, one component, parses in < 1 s, < 1 MB. Dijkstra itself is T10 |
| 3 Nov 2026 | T10 library | `router.ts` | 33 new tests. Six hand-computed fixture paths match (635, 634, 730, 642, 642, null). An independent Floyd-Warshall agrees with Dijkstra on all 400 pairs of the 20-node fixture. Confirmed edge blocks both directions; a crossed confirmed edge is never in the avoiding route; grey fallback marks hazards; cost_s = sum(len x p)/1.2; unknown hazard edge ids listed; snapping refuses over 150 m and says why; verified facilities only; changed-edge detection. Real ward graph: route built in well under 500 ms. 8 mutations (reported x1, confirmed not excluded, hazards ignored, no snap limit, unknown dropped, weaker state wins, unverified offered, one direction only) each fail the tests. Not done: Route screen, second-phone reroute check |
| 3 Nov 2026 | T16 | profile in SOS | 16 new tests plus 2 phone-side. Validator: name 1-60 code points (emoji counts as one), blood_group the 8 groups or unknown, age integer 0-120, hazard carrying any gets 400 naming the field. Schema version 3 with a CHECK that a hazard row cannot hold them; a version 2 file is refused and left untouched. Curls on `npm start` (scratch DB): SOS with the three fields stored and returned by `/api/reports` with `device_id` absent; repeat POST x2 same md5; different profile data on repeat changes nothing; hazard with blood_group gives 400 `blood_group: not allowed on a hazard report`. 6 mutations each fail the tests. `/api/status` does not return the profile. `npm run check` exit 0 |
| 3 Nov 2026 | T17 | locate beacon | 11 gateway tests (wrong/missing PIN 401 and nothing changes; PIN checked before the id; 200 `{id, locate_requested_at}`; one `locate` event row; repeat returns the same time and writes nothing; works on an acknowledged SOS without changing state; hazard 422, unknown 404, bad id 400; receipt still byte-identical; 405 with Allow; storage fault 503) plus 9 phone-side tests (noteLocate once, Stop remembered across reopen, SOS only, status answer stored by sync, malformed time ignored, wrong node ignored, acknowledged SOS still polled). 8 mutations each fail the tests. Curls on `npm start`: wrong PIN 401, no PIN 401, right PIN 200, repeat same time, status returns it, GET gives 405. Two existing tests changed because the contract changed: the exact `/api/status` body gained `locate_requested_at`, and the T16 version assertion became a column check. Not run: the tone itself and the "within one sync (5 s) with the app open" check, which need the screen |
| 3 Nov 2026 | T20 | `scripts/seed-demo.mjs` | 14 new tests: every generated report passes the real validator; every note starts with `SIMULATED: ` and the script prefix equals `src/lib/simulated.ts`; all positions inside the ward; hazards on real edges of `public/graph.json` and no profile fields; deterministic per seed; verifier plan matches kinds; through the real route handlers all 200, all stored, labelled; a second run adds no rows and receipts are byte-identical; acknowledge/confirm/clear/locate work and repeat cleanly; no PIN skips verifier actions; a down gateway is reported not thrown and the PIN never appears in the result. 7 mutations each fail the tests. Real run on `npm start`: run 1 posted 14, verifier 6, failed 0; run 2 identical; `/api/reports` shows 14 rows all SIMULATED, no `device_id`, 1 with locate set; `/api/hazards` 5 rows; PIN in neither log. A wrong gateway port: 14 failed, readable message. Not done: the dashboard label (screen) and "none on a survivor phone chip" is true by construction (seeded reports never enter a phone queue) but not shown in a browser |
| 3 Nov 2026 | T03 follow-ups | R4, R5, R6, R8, R9, R10, R11, R13 | 24 new tests. Failed first (R4 clear with null edge_id answered 200 and changed nothing; R5 an old-schema file was switched to WAL before being refused, now byte-identical after refusal; R8 `2026-02-31`, `04-31`, `T24:00`, `02-29` in a non-leap year were accepted; R11 `.env.example` had a relative DB_PATH; R13 two copies of the regex). Already true, now locked by a test with a mutation that fails it (R6 hazard_type from the newest and received_at from the earliest report, both directions; R9 PIN before id; R10 `synchronous` is 2). 8 mutations each fail the tests. Not done: R7 (wait for the dashboard), R12 (contract question: how strictly to validate `edge_id`; the `min-max-key` shape is now possible because T09 exists). `npm run check` exit 0 |

Not tested: a phone talking to the gateway, load with many simultaneous clients, power loss, a wrong system clock.

Notes on how T02 was produced:
- The state machine and English chips were first written on 1 Nov against decisions made in chat (5 states, 4 events, repeats return the same state). The contract table in plan section 4 was written on 2 Nov, after that first implementation, and the code and tests were then corrected to match it. It was not produced before the original implementation.
- The 1 Nov entries for `npm test` (61 pass, 1 todo) are superseded by the 2 Nov results above.
- T01 acceptance is still pending explicit confirmation. T02 acceptance is held until then and until the contract is reviewed.

## Bangla string sign-off
The Bangla chip text in `src/lib/strings.ts` (5 chips) is the initial approved product copy, supplied by the team lead on 2 Nov 2026. **Independent Bangla usability review is still pending.**

Signed off by: ___ on ___
