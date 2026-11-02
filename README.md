# QuakeShield

Offline-first earthquake SOS and hazard app for one Dhaka ward (AI Builders Congress, Climate Shield challenge).

> **Scope since 3 Nov 2026:** the project is shown as an interactive **laptop simulation** at `/demo` (phone frames beside the real dashboard, simulated radio), not on real phones. It runs on the real gateway API and state machine. Real-phone testing is roadmap. See plan sections 1a and 1b, and [docs/DECISIONS.md](docs/DECISIONS.md).

After a big quake the phone network is usually down. QuakeShield lets a person save an SOS on their phone, send it to a local **gateway** (a laptop or hotspot phone with no internet) when in range, and lets volunteer **verifiers** confirm reports and road hazards on a dashboard.

One Next.js project holds all three parts:

| Part | Where | Who uses it |
|---|---|---|
| Survivor app (PWA) | `/` | People in the ward |
| Gateway API | `/api/*` | Runs on the gateway device |
| Verifier dashboard | `/dashboard` | Volunteers (PIN) |

## Current status

> Updated after every task. Last update: 3 Nov 2026, reliability sprint: strict hazard edge ids (R12), outage vs defect logging (R7), two-process SQLite test, adversarial review fixes.

**Stage:** Gate 1, offline core (due 2 Nov). 3 of 7 tasks built. T01 accepted by the team lead (2 Nov). T02 committed, not accepted. T03 built, audited, reviewed twice and curl-verified; its three blocking review findings are fixed and re-proved by a second reviewer, whose verdict is Approve. Security review: no HIGH or MEDIUM findings. Not accepted.
**Working on:** backend-first sequence (team lead, 3 Nov). Done so far: T06 logic (`queue.ts`), T07 logic (`sync.ts`), T09 (`npm run graph`, `public/graph.json`: 622 nodes, 856 edges, 54.6 km, 105 KB), T10 library (`router.ts`), T16 (profile fields), T17 (locate beacon), T20 (`scripts/seed-demo.mjs`), and the T03 review follow-ups R4, R5, R6, R8, R9, R10, R11, R13 (R7 waits for the dashboard, R12 is a contract question). T04 and T05 wait for the team lead's confirmation. T03 waits for the team lead and the Next.js expert's review; T02 stays "committed, not accepted". Backend handoff note: [docs/HANDOFF.md](docs/HANDOFF.md); schema history: [docs/SCHEMA.md](docs/SCHEMA.md).
**Next up:** nothing is left that is purely backend and unblocked. See "Blocked on" for what each remaining task waits for (T13 classifier owner and key for T18, desk-verified exits for T14, the UI team for screens). Waiting for the team lead's confirmations of T04 to T20.
**Teammate PR #1:** `src/lib/offline-queue.ts` (254 lines) was merged on 2 Nov. It is not wired in and not tested, and it breaks invariants 1 to 3 (marks reports received on any HTTP 200, never persists to IndexedDB, own state names). T21 says to reconcile it with T06's `queue.ts` first; do not build on it as it is.

### Tasks

Full list with "Done when" for each: [docs/TASKS.md](docs/TASKS.md).

| Task | What | Status |
|---|---|---|
| T01 | Scaffold, pinned deps, `/api/hazards` stub | **Accepted** by the team lead on 2 Nov 2026 |
| T02 | State machine (`src/lib/state.ts`) and chip texts | Committed, not accepted. Automated tests green. **Acceptance pending final review of plan section 4** |
| T03 | Gateway API and SQLite | Built, then hardened in three audit batches, then reviewed (verdict: request changes) and the three blocking findings fixed in `017c40b..4394acf`. Second review in a fresh session (2 Nov): the three fixes re-proved, 55-mutation pass, curls and `npm run check` green, verdict **Approve**; six small follow-ups R8 to R13 in TASKS.md. Security review: no findings. `npm run check` passes (385 tests); the plan's four curls and three Done-when checks pass against the production build. **Not accepted**: awaiting the team lead and the Next.js expert's review of the critical files |
| T04 | Map page | Built. Checked in Chromium on the laptop with simulated GPS (pivot): map, roads and English labels render from the local pack, GPS dot and accuracy circle, banner over 100 m, long-press pin, permission refused. **Awaiting confirmation** |
| T05 | Offline map (shrunk by the pivot: local pack, build date on screen) | Built. Map date shows "Map built 2026-11-02". With every non-localhost request blocked in Chromium, the map draws in 1.0 s with 0 external requests and 0 errors. No service-worker pack, by design. **Awaiting confirmation** |
| T06 | IndexedDB queue and one-tap SOS | Logic half built: `src/lib/queue.ts`, 22 tests (survives reopen, per-phone namespace, no fetch, states only through `transition()`). The `/sos` and `/mine` screens are left for the UI team. Not accepted |
| T07 | `sync()` and freshness strip | Logic half built: `src/lib/sync.ts`, 22 tests (node must be `gateway`, retry is the same POST, one run at a time, 5 s per call, 5 s / 30 s loop, nothing while hidden). The freshness strip is a screen, left for the UI team: it reads `gateway_last_seen` and `hazards_as_of` from the queue's meta. Gate 1's browser Done-when is **not** yet run. Not accepted |
| T08 | Hazard report | Not started |
| T09 | Routing graph script | Built. `npm run graph` builds `public/graph.json` offline from the same OSM extract as the map (622 nodes, 856 edges, one connected network, 105 KB). `src/lib/graph.ts` parses it strictly. The 20-node fixture `graph20.json` has 6 hand-computed expected paths for T10. Not accepted. The optional OSM-tag extra is not built (needs the team lead's OK) |
| T10 | Dijkstra and route screen | Library half built: `src/lib/router.ts`, 33 tests (hand-computed fixture paths, Floyd-Warshall cross-check on all 400 pairs, confirmed blocks both directions, reported x3, unknown hazard edges listed, snapping refuses > 150 m, three nearest verified facilities, changed-edge detection). The Route screen and the 500 ms second-phone check are left for the UI team. Not accepted |
| T11 | Verifier dashboard | Not started |
| T12 | Bangla and English strings, help page | Not started |
| T13 | Classifier (separate branch, separate owner) | Not started |
| T14 | Exits as destinations | Not started (data only; needs exits verified from OpenStreetMap at the desk) |
| T15 | Medical ID | Not started (screen and phone store; left for the UI team) |
| T16 | Profile in SOS | Built (gateway and phone side): optional SOS-only `name`, `blood_group`, `age` in the validator, schema version 3 (a version 2 file is still refused), `/api/reports` returns them and never `device_id`, a hazard carrying them gets 400, repeat receipts still byte-identical. Curl-checked on the production build. The dashboard column is left for the UI team. Not accepted |
| T17 | Locate beacon | Gateway and phone side built: `POST /api/alert/:id` (PIN, SOS only; repeat changes nothing; one `locate` event row; not a state, `state.ts` untouched), `/api/status` and `/api/reports` return `locate_requested_at`, phones store the request during `sync()` (`pendingLocate()`, `stopLocate()`). Schema is now version 4. Curl-checked on the production build. The tone, the message and the dashboard Locate button are screens, left for the UI team. Not accepted |
| T18 | AI triage and brief | Not started |
| T19 | Local model fallback | Cut from the demo path (roadmap) |
| T20 | Demo data | Built: `node scripts/seed-demo.mjs` posts 14 simulated reports (8 SOS, 6 hazards on real graph edges) through the real API with Node fetch; with `VERIFIER_PIN` it also acknowledges, confirms, clears and asks one phone to locate. Every note starts with `SIMULATED: ` (`src/lib/simulated.ts` is what the dashboard checks). Deterministic: a second run adds nothing and receipts are byte-identical. Run against the production build twice (14 posted, 6 verifier actions, 0 failed; the PIN appears in no log). The SIMULATED label on the dashboard is a screen, left for the UI team. Not accepted |
| T21 | Demo shell (`/demo`) | Not started (screen; left for the UI team) |
| T22 | Scenario | Not started |

### Done so far

- T04 (built, awaiting confirmation): the survivor map at `/`. Renders the Shyamoli ward from `public/map` with zero requests leaving the laptop; blue dot and accuracy circle; banner when accuracy is worse than 100 m, while locating and when permission is refused; long-press (or right-click) drops a manual pin. The SOS button links to `/sos`, which does not exist until T06; Report and Route are disabled stubs. The UI labels are English in both languages until the Bangla is supplied in T12. Screenshots in `docs/screenshots/t04-*.png`.
- T03 second review and security review, 2 Nov (review only, no code changed): a fresh reviewer re-proved the three blocking fixes (emptied `.env.example` fails 7 tests; matcher removed from `sw.ts` fails the build at `check-sw`; T02 wording matches `state.test.ts`), ran 55 single-condition mutations (42 caught, 2 equivalent, 11 survived, none a bug), the plan's four curls and checks A to C against the production build, and `npm run check` (385 tests). Verdict Approve, with follow-ups R8 to R13 in [docs/TASKS.md](docs/TASKS.md). A read-only security review of the same range found no HIGH or MEDIUM issues. Full record in [docs/test-log.md](docs/test-log.md).
- T03 review fixes, 2 Nov (`017c40b..4394acf`, five small commits, nothing accepted): `.env.example` restored and guarded by a test after batch 1 had emptied it; `scripts/check-sw.mjs` runs after every `next build` and fails the build if the worker could cache `/api` (proved by deleting the matcher); TASKS.md T02 Done-when amended to "every illegal pair (11) plus unknown inputs" on the team lead's decision; `npm run check` added (`tsc`, lint, tests, build); the four optional findings are listed in TASKS.md as follow-ups R4 to R7. Decisions are in [docs/DECISIONS.md](docs/DECISIONS.md).
- Audit fixes, batch 3 of 3 (nothing here is accepted): stack packages are pinned to exact versions, with a test that rejects `^` and checks the lockfile agrees; the service-worker `/api` matcher now also covers bare `/api` and is tested, and the built `sw.js` was checked for it; `public/sw.js` is on the ESLint ignore list, so `npm run lint` now passes; placeholder 192 and 512 icons are in the manifest (a flat red square, replace before submission); unsupported methods answer 405 with `Allow` and `Cache-Control: no-store`, and each route answers `OPTIONS` itself.
- Audit fixes, batch 2 of 3 (nothing here is accepted): an event log (`report_events`) is written in the same database transaction as every insert and state change, and a failed event write rolls the change back; Clear is now per edge (one Clear clears every open report on that edge, one event row each); `clear` is legal from `received` as well as `confirmed` (the one `state.ts` change, approved by the team lead, so T02 is now even less "accepted": its contract changed); `GET /api/status` and `GET /api/hazards` carry `server_time`, POST receipts are unchanged. A database from before this batch is refused (schema version 2). Known gaps: events record no actor (the PIN is shared), and nothing stops the database from editing event rows.
- Audit fixes for T01 to T03, batch 1 of 3 (nothing here is accepted). **Correction, 2 Nov:** this batch emptied `.env.example` by mistake (a bad edit truncated it); it was reported as having gained a PIN note. The review caught it; the file is restored with its six placeholder lines plus the PIN and `DB_PATH` notes, and a test now guards it. The rest of the batch: weak or placeholder `VERIFIER_PIN` is treated as unset (401); the 16 KB body cap now holds while the stream is read, with or without `Content-Length`; `foreign_keys` on and WAL verified; all five routes export `runtime = "nodejs"` and `dynamic = "force-dynamic"`; a 503 logs only the route and an error code; `DB_PATH` is made absolute and printed at server start; field caps (`edge_id`, `app_version`, `accuracy_m`, `created_at`); a database check that ties report kind to state; `chipText` returns `null` for an unknown language or state; `device_id` is no longer returned by `/api/reports`. A database file from before this batch is refused (move it aside; there is no migration yet). Batches 2 (audit trail, edge-wide Clear, `server_time`) and 3 (pinned versions, service-worker test, lint ignore, icons, 405 headers) are next.
- T03 (built, awaiting confirmation): the gateway API. `POST /api/report` (validates, inserts once, a repeat id returns the original receipt byte-for-byte, bad body is 400 with a reason, a storage fault is 503), `GET /api/status/:id`, `GET /api/hazards` (one row per edge, strongest state, cleared omitted), `GET /api/reports` and `POST /api/verify/:id` (both need the `X-Verifier-Pin` header; verify checks report kind and calls `transition()` from `state.ts`). SQLite in WAL mode via `src/lib/db.ts`. The API contract, including the receipt shape and the four curls, is in plan section 4 ("Gateway API contract"); the team lead has not yet reviewed that text. Checked: ten POSTs of one id gave 1 row and 10 identical receipts, a malformed body gave 400, a wrong PIN gave 401, and data and receipts survived a real server restart.
- T02 (committed, not yet accepted): `transition(current, event)` in `src/lib/state.ts`, a branched lifecycle (SOS: saved, gateway, acknowledged. Hazard: saved, gateway, confirmed, cleared) with 4 events (gateway_receipt, acknowledge, confirm, clear). Repeating an event returns the same state; every other pair throws. Five chips in Bangla and English in `src/lib/strings.ts`. The contract is in plan section 4. It checks lifecycle legality only: report kind, authorisation and receipt evidence must be validated by the caller. 86 tests pass; type check and build pass; `npm run lint` fails, but only on the generated `public/sw.js`, and it fails the same way at the T01 commit.
- T01 (accepted 2 Nov): Next.js 15 app builds and serves. `GET /api/hazards` returns `{"as_of": "...", "hazards": []}`. Service worker is set up and never caches `/api/*`.

### Not built yet

Everything a user would see: the map, SOS button, offline queue, sync, status chips, hazard reports, routing, dashboard, translations and classifier. The API exists, but nothing calls it yet; there is no `sync()` and no dashboard page.

### Blocked on

- Review of plan section 4: the "State machine contract" (T02 is not accepted until then) and the new "Gateway API contract" (T03).
- Team lead to decide whether TASKS.md T03 should list the audit additions (event log, per-edge Clear, `server_time`, 405/OPTIONS, PIN strength, schema version, `check-sw`), which are in plan section 4 and in the code but not in the task entry. CLAUDE.md forbids features that are not in TASKS.md; the second review flagged the mismatch. Also R12 (what an `edge_id` may look like before T09).
- Independent Bangla usability review of the five chip texts. The current Bangla is the initial approved product copy.
- A decision on the `cleared` chip colour (none assigned yet).
- Known limits after the audit fixes, for review: an unknown path under `/api/` still returns Next.js's HTML 404; five unused `/_next/static/chunks/app/api/*/route-*.js` files are precached (harmless, not API responses); `@types/better-sqlite3` was added to the dev dependencies without asking and is still there; the shared PIN and the lack of rate limits are as before; the shared PIN travels over plain HTTP; a hazard report queued before a Clear but synced after it reappears as `received`; no ward bounding-box check yet; `created_at` is only range-checked (2020 to 2099), so a phone whose clock is reset to before 2020 is refused with 400 and the phone marks that report malformed; no rate limit; the 100-simultaneous-users test is not part of the plan (see the amendment draft).
- Team lead to decide on [docs/AMENDMENT-DRAFT.md](docs/AMENDMENT-DRAFT.md) (100-user test target, build log).
- Team lead to confirm, by hand, what OpenStreetMap could not: the three hospitals' phone numbers (only one is in OSM), the Bangla names of Suhrawardy hospital and the two open spaces, that Shyamoli Park and the Iqbal Road ground are open ground and not fenced, and the Bangla spelling of the ward name. All are marked in `data/facilities.json` and `data/ward.json`.
- Four role names in the plan, section 7.
- **T18 (AI triage and brief)** builds on T13, the classifier, which is a separate branch and owner and needs a Groq key in `.env.local`. Not started. Decision for the team lead: build only the rule-based part now (priority score with reasons, duplicate-SOS grouping, density by area), labelled "automatic suggestion" and not "AI", or wait for T13.
- **T14 (exits as destinations)** needs the ward's exit and assembly points verified at the desk from OpenStreetMap by a person; I did not invent any.
- **T15, T08, T11, T12, T21 and the screens of T06, T07, T10, T16, T17, T20** are UI work, left for the UI team on top of the tested modules (`queue.ts`, `sync.ts`, `router.ts`, `graph.ts`, `simulated.ts`). T22 (scenario) waits for the demo shell.
- T19 (local model) is cut from the demo path.
- Team lead to confirm schema version 4 and the choice to keep polling an acknowledged SOS (docs/DECISIONS.md, 3 Nov).

### Key dates

Deadline extended to **20 Nov** (team lead, 3 Nov). The dates below are the proposal in plan section 1a and are **not final** until the team lead confirms them. The tier plan and the 6 Nov stretch gate no longer apply.

| Date | Milestone (proposed) |
|---|---|
| 3 to 5 Nov | Gate 1: T04 to T07 (offline core) |
| 6 to 8 Nov | T08 to T11: hazard report, graph, routing with exits, dashboard |
| 9 to 11 Nov | Medical ID, profile in SOS, locate beacon |
| 12 to 14 Nov | AI, demo data, T12 strings and help |
| 15 Nov | Feature freeze |
| 16 to 17 Nov | Tests in `/demo`, E1 scored |
| 18 to 19 Nov | Video, summary, README |
| 20 Nov | Submit |
| 26 Dec | Final onsite |

## Run it

Needs Node 22 or newer.

```bash
npm install
cp .env.example .env.local     # then set VERIFIER_PIN to a real secret; an empty one locks the verifier routes
npm test
npm run build && npm start -- -H 0.0.0.0 -p 3000
```

- `npm run dev` is for layout work only. The service worker is off there, so never test offline behaviour on it.
- The `/demo` page (T21) will run on `localhost`, which is a secure context, so no browser flag is needed. If you do try a real phone, service workers on plain HTTP need the Chrome flag `unsafely-treat-insecure-origin-as-secure` on that phone; that is roadmap, not a task.

## Map build (done once; rerun only when the ward or the OSM data changes)

The map is a real OpenStreetMap extract of the Shyamoli demo ward, served locally so it renders with no network.

```bash
npm run map path/to/bangladesh-latest.osm.pbf   # from https://download.geofabrik.de/asia/bangladesh.html
npm run map                                     # rebuild from the committed data/ward.osm.pbf
```

Outputs: `public/map/ward.pmtiles` (295 KB, zoom 13 to 16), `public/map/build.json` (OSM data timestamp and build date, shown on screen), `public/facilities.json`. Tools, none needing root on Ubuntu 24.04: `osmium-tool` and `tippecanoe` via `apt-get download` + `dpkg -x` into `~/.local/quakeshield-tools/root` with wrapper scripts in `~/.local/quakeshield-tools/bin` (the build script adds that directory to `PATH` if present), the `pmtiles` CLI from the go-pmtiles GitHub release, and `osmnx` in `.venv` (`python3 -m venv .venv && .venv/bin/pip install osmnx`) for the routing graph in T09. Map data © OpenStreetMap contributors, ODbL. Glyphs: Noto Sans Regular, SIL OFL 1.1, Latin ranges only (`public/map/glyphs/LICENSE-fonts.txt`); tile labels are English/ASCII only, Bangla names go in HTML markers (plan B5). Known quirk: do not add a per-feature `tippecanoe.minzoom` in `data/osm-to-geojson.py`; tippecanoe 2.49 then keeps one feature per layer per tile.

## Working on this repo

- Read [CLAUDE.md](CLAUDE.md) first. It has the rules and the invariants that must never be broken.
- Read [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md): section 3 is the feature list, section 4 the locked contracts, section 6 the tests.
- One task at a time, top to bottom in [docs/TASKS.md](docs/TASKS.md). Write the test first. `npm test` must be green before every commit.
- Commit format: `T07: sync loop, 3 queued reports turn blue`.
- Pull before you start and tell the team which task you took, so two people don't build the same one.
- Never commit secrets. Keys go in `.env.local` only.

## Stack

Next.js 15 (App Router), TypeScript, Tailwind, better-sqlite3 (WAL), maplibre-gl, pmtiles, idb, @serwist/next + serwist, vitest.

## Layout

```text
src/app/    pages, API routes, service worker (sw.ts)
src/lib/    db, reports (queries), validate, auth, http, state machine, queue, sync, router, geo, strings
public/     manifest, map files, graph.json, facilities.json
data/       ward.json and map/graph build scripts
docs/       plan, tasks, test log, eval, amendment draft
```

## Map data

Map data will come from OpenStreetMap (c) OpenStreetMap contributors. Attribution and license details will be added with the map build scripts.
