1| # QuakeShield
2| 
3| Offline-first earthquake SOS and hazard app for one Dhaka ward (AI Builders Congress, Climate Shield challenge).
4| 
5| After a big quake the phone network is usually down. QuakeShield lets a person save an SOS on their phone, send it to a local **gateway** (a laptop or hotspot phone with no internet) when in range,[...] 
6| 
7| One Next.js project holds all three parts:
8| 
9| | Part | Where | Who uses it |
10| |---|---|---|
11| | Survivor app (PWA) | `/` | People in the ward |
12| | Gateway API | `/api/*` | Runs on the gateway device |
13| | Verifier dashboard | `/dashboard` | Volunteers (PIN) |
14| 
15| ## Current status
16| 
17| > Updated after every task. Last update: 2 Nov 2026, after the second T03 review (verdict Approve, not accepted) and a security review (no findings).
18| 
19| **Stage:** Gate 1, offline core (due 2 Nov). 3 of 7 tasks built. T01 accepted by the team lead (2 Nov). T02 committed, not accepted. T03 built, audited, reviewed twice and curl-verified; its three[...]
20| **Working on:** nothing in progress. T03 waits for the team lead's confirmation and the Next.js expert's review of the critical files (`state.ts`, `db.ts`, `reports.ts`, the report and verify rout[...]
21| **Next up:** T04, the map page. It cannot be verified without the ward bounding box and a phone with the Chrome flag set.
22| 
23| ### Tasks
24| 
25| Full list with "Done when" for each: [docs/TASKS.md](docs/TASKS.md).
26| 
27| | Task | What | Status |
28| |---|---|---|
29| | T01 | Scaffold, pinned deps, `/api/hazards` stub | **Accepted** by the team lead on 2 Nov 2026 |
30| | T02 | State machine (`src/lib/state.ts`) and chip texts | Committed, not accepted. Automated tests green. **Acceptance pending final review of plan section 4** |
31| | T03 | Gateway API and SQLite | Built, then hardened in three audit batches, then reviewed (verdict: request changes) and the three blocking findings fixed in `017c40b..4394acf`. Second review in[...]
32| | T04 | Map page | Not started. Needs ward bbox and a phone |
33| | T05 | Offline pack (service worker, PMTiles) | Not started |
34| | T06 | IndexedDB queue and one-tap SOS | Not started |
35| | T07 | `sync()` and freshness strip | Not started. Finishing it passes Gate 1 |
36| | T08 | Hazard report | Not started |
37| | T09 | Routing graph script | Not started |
38| | T10 | Dijkstra and route screen | Not started |
39| | T11 | Verifier dashboard | Not started |
40| | T12 | Bangla and English strings, help page | Not started |
41| | T13 | Classifier (separate branch, separate owner) | Not started |
42| 
43| ### Done so far
44| 
45| - T03 second review and security review, 2 Nov (review only, no code changed): a fresh reviewer re-proved the three blocking fixes (emptied `.env.example` fails 7 tests; matcher removed from `sw.t[...]
46| - T03 review fixes, 2 Nov (`017c40b..4394acf`, five small commits, nothing accepted): `.env.example` restored and guarded by a test after batch 1 had emptied it; `scripts/check-sw.mjs` runs after [...]
47| - Audit fixes, batch 3 of 3 (nothing here is accepted): stack packages are pinned to exact versions, with a test that rejects `^` and checks the lockfile agrees; the service-worker `/api` matcher [...]
48| - Audit fixes, batch 2 of 3 (nothing here is accepted): an event log (`report_events`) is written in the same database transaction as every insert and state change, and a failed event write rolls [...]
49| - Audit fixes for T01 to T03, batch 1 of 3 (nothing here is accepted). **Correction, 2 Nov:** this batch emptied `.env.example` by mistake (a bad edit truncated it); it was reported as having gain[...]
50| - T03 (built, awaiting confirmation): the gateway API. `POST /api/report` (validates, inserts once, a repeat id returns the original receipt byte-for-byte, bad body is 400 with a reason, a storage[...]
51| - T02 (committed, not yet accepted): `transition(current, event)` in `src/lib/state.ts`, a branched lifecycle (SOS: saved, gateway, acknowledged. Hazard: saved, gateway, confirmed, cleared) with 4[...]
52| - T01 (accepted 2 Nov): Next.js 15 app builds and serves. `GET /api/hazards` returns `{"as_of": "...", "hazards": []}`. Service worker is set up and never caches `/api/*`.
53| - Merged branch note: the offline core from T01–T03 is now reflected here. This includes the scaffold and `/api/hazards` stub, the state machine and locked chip text, and the gateway API with SQLite persistence, audit fixes, and event logging. No later tasks or UI flows are claimed beyond this merged work.
54| 
55| ### Not built yet
56| 
57| Everything a user would see: the map, SOS button, offline queue, sync, status chips, hazard reports, routing, dashboard, translations and classifier. The API exists, but nothing calls it yet; ther[...]
58| 
59| ### Blocked on
60| 
61| - Review of plan section 4: the "State machine contract" (T02 is not accepted until then) and the new "Gateway API contract" (T03).
62| - Team lead to decide whether TASKS.md T03 should list the audit additions (event log, per-edge Clear, `server_time`, 405/OPTIONS, PIN strength, schema version, `check-sw`), which are in plan sect[...]
63| - Independent Bangla usability review of the five chip texts. The current Bangla is the initial approved product copy.
64| - A decision on the `cleared` chip colour (none assigned yet).
65| - Known limits after the audit fixes, for review: an unknown path under `/api/` still returns Next.js's HTML 404; five unused `/_next/static/chunks/app/api/*/route-*.js` files are precached (harml[...]
66| - Team lead to decide on [docs/AMENDMENT-DRAFT.md](docs/AMENDMENT-DRAFT.md) (100-user test target, build log).
67| - Hand tasks from the top of `docs/TASKS.md`, which need a real phone and a walk of the ward:
68|   - Chrome flag set on 2 test phones (spike S1)
69|   - Gateway device chosen (S2)
70|   - 10-minute Wi-Fi hold test (S3)
71|   - `data/ward.json` (ward bounding box)
72|   - `data/facilities.json` (3 hospitals, 2 open spaces)
73|   - Four role names in the plan, section 7
74| 
75| ### Key dates
76| 
77| | Date | Milestone |
78| |---|---|
79| | 2 Nov | Offline core (T01–T07) |
80| | 6 Nov | Stretch decision |
81| | 8 Nov | Feature freeze |
82| | 10 Nov | Working model: tests T1–T14 run on real phones |
83| | 12 Nov | Video and one-page summary |
84| | 13 Nov | Submit (portal deadline 15 Nov 12:00) |
85| | 26 Dec | Final onsite |
86| 
87| ## Run it
88| 
89| Needs Node 22 or newer.
90| 
91| ```bash
92| npm install
93| cp .env.example .env.local     # then set VERIFIER_PIN to a real secret; an empty one locks the verifier routes
94| npm test
95| npm run build && npm start -- -H 0.0.0.0 -p 3000
96| ```
97| 
98| - `npm run dev` is for layout work only. The service worker is off there, so never test offline behaviour on it.
99| - To open the app from a phone, use the laptop's IP on port 3000. Service workers on plain HTTP need the Chrome flag `unsafely-treat-insecure-origin-as-secure` on each test phone.
100| 
101| ## Working on this repo
102| 
103| - Read [CLAUDE.md](CLAUDE.md) first. It has the rules and the invariants that must never be broken.
104| - Read [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md): section 3 is the feature list, section 4 the locked contracts, section 6 the tests.
105| - One task at a time, top to bottom in [docs/TASKS.md](docs/TASKS.md). Write the test first. `npm test` must be green before every commit.
106| - Commit format: `T07: sync loop, 3 queued reports turn blue`.
107| - Pull before you start and tell the team which task you took, so two people don't build the same one.
108| - Never commit secrets. Keys go in `.env.local` only.
109| 
110| ## Stack
111| 
112| Next.js 15 (App Router), TypeScript, Tailwind, better-sqlite3 (WAL), maplibre-gl, pmtiles, idb, @serwist/next + serwist, vitest.
113| 
114| ## Layout
115| 
116| ```text
117| src/app/    pages, API routes, service worker (sw.ts)
118| src/lib/    db, reports (queries), validate, auth, http, state machine, queue, sync, router, geo, strings
119| public/     manifest, map files, graph.json, facilities.json
120| data/       ward.json and map/graph build scripts
121| docs/       plan, tasks, test log, eval, amendment draft
122| ```
123| 
124| ## Map data
125| 
126| Map data will come from OpenStreetMap (c) OpenStreetMap contributors. Attribution and license details will be added with the map build scripts.
127| 
