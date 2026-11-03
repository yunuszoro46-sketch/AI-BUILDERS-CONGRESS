# Progress log

The long history that used to sit in the README. It is kept word for word, newest first, so nothing is lost. For the current state read [README.md](../README.md); for the latest backend detail read [HANDOFF.md](HANDOFF.md); for per-check evidence read [test-log.md](test-log.md).

## Done so far (old README entries, newest first)

- T04 (built, awaiting confirmation): the survivor map at `/`. Renders the Shyamoli ward from `public/map` with zero requests leaving the laptop; blue dot and accuracy circle; banner when accuracy is worse than 100 m, while locating and when permission is refused; long-press (or right-click) drops a manual pin. The SOS button links to `/sos`, which does not exist until T06; Report and Route are disabled stubs. The UI labels are English in both languages until the Bangla is supplied in T12. Screenshots in `docs/screenshots/t04-*.png`.
- T03 second review and security review, 2 Nov (review only, no code changed): a fresh reviewer re-proved the three blocking fixes (emptied `.env.example` fails 7 tests; matcher removed from `sw.ts` fails the build at `check-sw`; T02 wording matches `state.test.ts`), ran 55 single-condition mutations (42 caught, 2 equivalent, 11 survived, none a bug), the plan's four curls and checks A to C against the production build, and `npm run check` (385 tests). Verdict Approve, with follow-ups R8 to R13 in [docs/TASKS.md](docs/TASKS.md). A read-only security review of the same range found no HIGH or MEDIUM issues. Full record in [docs/test-log.md](docs/test-log.md).
- T03 review fixes, 2 Nov (`017c40b..4394acf`, five small commits, nothing accepted): `.env.example` restored and guarded by a test after batch 1 had emptied it; `scripts/check-sw.mjs` runs after every `next build` and fails the build if the worker could cache `/api` (proved by deleting the matcher); TASKS.md T02 Done-when amended to "every illegal pair (11) plus unknown inputs" on the team lead's decision; `npm run check` added (`tsc`, lint, tests, build); the four optional findings are listed in TASKS.md as follow-ups R4 to R7. Decisions are in [docs/DECISIONS.md](docs/DECISIONS.md).
- Audit fixes, batch 3 of 3 (nothing here is accepted): stack packages are pinned to exact versions, with a test that rejects `^` and checks the lockfile agrees; the service-worker `/api` matcher now also covers bare `/api` and is tested, and the built `sw.js` was checked for it; `public/sw.js` is on the ESLint ignore list, so `npm run lint` now passes; placeholder 192 and 512 icons are in the manifest (a flat red square, replace before submission); unsupported methods answer 405 with `Allow` and `Cache-Control: no-store`, and each route answers `OPTIONS` itself.
- Audit fixes, batch 2 of 3 (nothing here is accepted): an event log (`report_events`) is written in the same database transaction as every insert and state change, and a failed event write rolls the change back; Clear is now per edge (one Clear clears every open report on that edge, one event row each); `clear` is legal from `received` as well as `confirmed` (the one `state.ts` change, approved by the team lead, so T02 is now even less "accepted": its contract changed); `GET /api/status` and `GET /api/hazards` carry `server_time`, POST receipts are unchanged. A database from before this batch is refused (schema version 2). Known gaps: events record no actor (the PIN is shared), and nothing stops the database from editing event rows.
- Audit fixes for T01 to T03, batch 1 of 3 (nothing here is accepted). **Correction, 2 Nov:** this batch emptied `.env.example` by mistake (a bad edit truncated it); it was reported as having gained a PIN note. The review caught it; the file is restored with its six placeholder lines plus the PIN and `DB_PATH` notes, and a test now guards it. The rest of the batch: weak or placeholder `VERIFIER_PIN` is treated as unset (401); the 16 KB body cap now holds while the stream is read, with or without `Content-Length`; `foreign_keys` on and WAL verified; all five routes export `runtime = "nodejs"` and `dynamic = "force-dynamic"`; a 503 logs only the route and an error code; `DB_PATH` is made absolute and printed at server start; field caps (`edge_id`, `app_version`, `accuracy_m`, `created_at`); a database check that ties report kind to state; `chipText` returns `null` for an unknown language or state; `device_id` is no longer returned by `/api/reports`. A database file from before this batch is refused (move it aside; there is no migration yet). Batches 2 (audit trail, edge-wide Clear, `server_time`) and 3 (pinned versions, service-worker test, lint ignore, icons, 405 headers) are next.
- T03 (built, awaiting confirmation): the gateway API. `POST /api/report` (validates, inserts once, a repeat id returns the original receipt byte-for-byte, bad body is 400 with a reason, a storage fault is 503), `GET /api/status/:id`, `GET /api/hazards` (one row per edge, strongest state, cleared omitted), `GET /api/reports` and `POST /api/verify/:id` (both need the `X-Verifier-Pin` header; verify checks report kind and calls `transition()` from `state.ts`). SQLite in WAL mode via `src/lib/db.ts`. The API contract, including the receipt shape and the four curls, is in plan section 4 ("Gateway API contract"); the team lead has not yet reviewed that text. Checked: ten POSTs of one id gave 1 row and 10 identical receipts, a malformed body gave 400, a wrong PIN gave 401, and data and receipts survived a real server restart.
- T02 (committed, not yet accepted): `transition(current, event)` in `src/lib/state.ts`, a branched lifecycle (SOS: saved, gateway, acknowledged. Hazard: saved, gateway, confirmed, cleared) with 4 events (gateway_receipt, acknowledge, confirm, clear). Repeating an event returns the same state; every other pair throws. Five chips in Bangla and English in `src/lib/strings.ts`. The contract is in plan section 4. It checks lifecycle legality only: report kind, authorisation and receipt evidence must be validated by the caller. 86 tests pass; type check and build pass; `npm run lint` fails, but only on the generated `public/sw.js`, and it fails the same way at the T01 commit.
- T01 (accepted 2 Nov): Next.js 15 app builds and serves. `GET /api/hazards` returns `{"as_of": "...", "hazards": []}`. Service worker is set up and never caches `/api/*`.

## Blocked on (as of the last README before the rewrite)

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

**Teammate PR #1:** `src/lib/offline-queue.ts` (254 lines) was merged on 2 Nov. It is not wired in and not tested, and it breaks invariants 1 to 3 (marks reports received on any HTTP 200, never persists to IndexedDB, own state names). T21 says to reconcile it with T06's `queue.ts` first; do not build on it as it is.


## README as it was on 4 Nov 2026, before the plan v6 rewrite (kept word for word)

The sections below describe the phone/gateway and public-web directions. Headings are pushed down one level.

## QuakeShield

AI-assisted earthquake incident triage for Dhaka (AI Builders Congress, Climate Shield challenge): messy Bangla, English and mixed-language reports become structured, explainable, uncertainty-aware assessments that help human responders decide what to review first. AI is advisory; a human decides. Web only. Public earthquake pages (`/quakes`) give supporting context.

> **Current direction (plan v6, project owner, 4 Nov 2026).** AI triage first: see plan v6 at the top of [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md) and the top block of [docs/TASKS.md](docs/TASKS.md). AI-3b accepted. AI-4 report experience built 4 Nov (awaiting browser confirmation). Next: AI-5 incident intelligence, AI-6 map, AI-8 browser proof. The plan v5 note below is history.

> **Earlier direction (plan v5, team lead, 3 Nov 2026).** The authoritative plan is **plan v5**, at the top of [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md), with [docs/AMENDMENT-PUBLIC-WEB.md](docs/AMENDMENT-PUBLIC-WEB.md) and tasks W1 to W8 in [docs/TASKS.md](docs/TASKS.md). `CLAUDE.md` already follows it. **Built so far on this direction: W1 (sign-off, accepted) and W2 (4 Nov): `GET /api/quakes` (USGS feed, last good copy kept) and the `/quakes` page with a list/map toggle, a magnitude filter, source and updated time, and a saved copy on the device; browser-checked on the production build, awaiting the team lead's confirmation. W3 (4 Nov): `/quakes/[id]` detail (magnitude, place, Dhaka and UTC time, depth, coordinates, distance after "Use my location", source with updated time and a link to the USGS event page, a small map, not-found and stale states) and a Statistics view on `/quakes` (counts per Dhaka day and per magnitude band for 14 days, plain SVG with printed counts, text summaries and tables). The server now fetches the USGS month feed and keeps 14 days, so the list and map cover 14 days too. Browser-checked on the production build, awaiting confirmation.** W4 to W8 are not started. The notes below describe earlier directions (the offline SOS app, the `/demo` laptop simulation, AI-first incident triage). They are kept as history and as built foundation, and where they disagree with plan v5, plan v5 wins.

> **Earlier note (written before plan v5).** The backend and the data layer are built and heavily tested. **Almost none of the screens are built.** The project cannot be demonstrated end to end yet: the map works, but there is no SOS screen, no hazard screen, no dashboard and no `/demo` page. Section 3 says exactly what exists, section 5 what comes next and who should do it.
>
> Earlier scope (3 Nov 2026, before plan v5): the final demo was to be an interactive **laptop simulation** at `/demo` (phone frames beside the real dashboard, simulated radio), not real phones. It runs on the real gateway API and the real state machine. Real-phone testing is roadmap.

*Last updated: 4 Nov 2026, after W2 (earthquake feed, `GET /api/quakes`, `/quakes` list and map; plan v5 is the current direction). Before that, 3 Nov 2026 (later): the first visible slice is built and browser-checked (see "Vertical slice" below). Earlier: the team lead chose the AI-first triage direction and AI slice 1 (contract, provider boundary with a mock, assess endpoint) was built. Update this file in the same commit as any task that changes what is done or what is next.*

> **Earlier direction change (3 Nov 2026, team lead; the product definition was superseded by plan v5 later the same day).** The plan was then **Master Plan v4**, at the top of [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md): a web-only, AI-first earthquake **incident-triage** demonstration for rescue coordinators. Where this README still describes the offline-first SOS app, the PWA or the PIN flow, plan v4 wins; those parts are kept as built foundation, not as the current demo, and this README is due a rewrite to match (follow-up). `CLAUDE.md` has not been updated yet ([docs/AMENDMENT-AI-TRIAGE.md](docs/AMENDMENT-AI-TRIAGE.md) lists the edits and one open question). **AI built so far: the assessment contract, a server-side provider boundary with a deterministic mock (not a real model), and `POST /api/assess/:id`. No real model is connected, there are no AI screens yet, and nothing AI-related has been browser-tested.**

> **Responder workspace (3 Nov 2026, browser-checked on `npm run build && npm start` with `AI_PROVIDER=mock`).** `/` now redirects to `/incidents`: a map-first workspace with the ward map filling most of the screen, a review queue with filters (AI priority, incident type, status, confidence, only-in-map-view), marker clustering, hazard lines from `/api/hazards`, a legend, and a selected-incident panel (priority and verification state, what happened, where, why the AI said so, uncertainty, what is missing, similar reports, suggested human step, original report and timeline collapsed). `/report` is a public form with a tap-to-place map, validation, progress and a success state with the report ID; it saves through `POST /api/submit`, which saves like `/api/report` and then runs the **deterministic mock** assessment on the server. The design system is in [design-system/quakeshield/MASTER.md](design-system/quakeshield/MASTER.md) with tokens in `src/app/globals.css`. Nothing on screen confirms, clears or dispatches anything; there is no SOS, Route or PIN screen. **AI-3b (4 Nov):** the assessment now runs after `/api/submit` has answered (`after()`), `/report` shows saved -> preparing -> available or unavailable, and `/incidents` shows "being prepared"; `GET /api/incidents/:id` added. **Not built:** real Gemini, `/briefing`, image upload (the backend has no image field), a routing screen (the router is library code only), review controls in the UI (T4; the review API `/api/incidents/:id/review` exists since T2 but has no passphrase until T3). Run it with `AI_PROVIDER=mock` in `.env.local`; `node scripts/seed-demo.mjs --assess` loads simulated reports with assessments. Open question: `/api/incidents` and `/api/submit` have no PIN.

### Contents

1. [What it is](#1-what-it-is)
2. [Status at a glance](#2-status-at-a-glance)
3. [What is done](#3-what-is-done)
4. [Strong and weak points](#4-strong-and-weak-points)
5. [What is next](#5-what-is-next)
6. [Task board](#6-task-board)
7. [For the UI team: how to build on the backend](#7-for-the-ui-team-how-to-build-on-the-backend)
8. [API reference](#8-api-reference)
9. [Run it, check it, rebuild data](#9-run-it-check-it-rebuild-data)
10. [Rules for working on this repo](#10-rules-for-working-on-this-repo)
11. [Layout, stack, documents](#11-layout-stack-documents)
12. [Key dates](#12-key-dates)
13. [Data and attribution](#13-data-and-attribution)

---

### 1. What it is

After a big earthquake the phone network is usually down. QuakeShield lets a person **save an SOS on their phone**, **send it to a local gateway** (a laptop or hotspot phone with no internet) when in range, and lets volunteer **verifiers** confirm reports and road hazards. Phones then show a **suggested walking route** that avoids confirmed hazards.

It never claims more than it knows. A report is "saved on this phone" until a gateway has returned a receipt. Nothing says "sent", "delivered", "help is coming", "safe route" or "real-time". A road with no reports is not shown as clear.

One Next.js project holds three parts:

| Part | Where | Who uses it | Built? |
|---|---|---|---|
| Survivor app (PWA) | `/` | People in the ward | Map only. SOS, report, route and "my reports" screens are not built |
| Gateway API | `/api/*` | Runs on the gateway device | **Yes**, tested |
| Verifier dashboard | `/dashboard` | Volunteers (PIN) | No |

How a report travels:

```text
phone: Save (state "saved", UUID made once, stored in IndexedDB)
   |  sync(): POST /api/report  (same body every retry)
   v
gateway: stores once, answers the SAME receipt every time  ->  phone state "gateway"
   |  verifier (PIN) acknowledges an SOS / confirms or clears a hazard
   v
phone polls GET /api/status/:id  ->  "acknowledged" | "confirmed" | "cleared"
phone polls GET /api/hazards     ->  hazard list used by the router
```

States: SOS `saved -> gateway -> acknowledged`; hazard `saved -> gateway -> confirmed -> cleared` (a hazard may also go `gateway -> cleared`). They never move backwards. All changes go through one function, `transition()` in `src/lib/state.ts`.

#### Start here (your first hour)

1. `npm install`, `cp .env.example .env.local` (set `VERIFIER_PIN` and an absolute `DB_PATH`), then `npm run build && npm start`. Open `http://localhost:3000`: you get the map. The red SOS button goes to `/sos`, which is a 404 today because that screen is the first thing to build.
2. Read [CLAUDE.md](CLAUDE.md) (the rules) and [docs/HANDOFF.md](docs/HANDOFF.md) (the latest backend state).
3. Pick the next task in [section 5](#5-what-is-next), tell the team, and build it on the modules in [section 7](#7-for-the-ui-team-how-to-build-on-the-backend). Run `npm run check` before every commit.

Words used here: a **chip** is the coloured status label on a report ("saved on this phone", "gateway has it", ...). **Gate 1** is the first milestone, the offline core (T04 to T07). An **edge** is one street segment in `public/graph.json`. **Idempotent** means doing it twice changes nothing more than doing it once. The **gateway** is the laptop or hotspot phone that runs the API. A **verifier** is a volunteer with the PIN.

### 2. Status at a glance

| | |
|---|---|
| Stage | Plan v5 (public earthquake web app): W1 accepted; W2 (feed and `/quakes`) built 4 Nov, awaiting browser confirmation; W3 to W8 not started. Earlier work: backend and data layer built; most other screens not started; Gate 1 browser check ("3 queued reports turn blue within 30 s") **not yet run** because the screens do not exist |
| Accepted by the team lead | **T01** and the **backend-hardening work** (R4 to R13 and the hardening slices), recorded 3 Nov (D7). T02 to T05, T09, T16, T17 and T20 are built and await confirmation; T06, T07 and T10 are logic only; the rest are not started. Acceptance is the team lead's alone |
| Automated checks | `npm run check` exit 0: type check, lint (0 errors, 0 warnings), **56 test files, 1005 passed** (4 Nov, after W2), production build, service-worker check. GitHub Actions runs the same on every push; recent runs passed |
| Verified how | Unit and API tests, curl against the production build, two real OS processes on one SQLite file, headless Chromium for the map. **Nothing has run on a real phone** |
| Branch / CI | `main`. GitHub Actions runs `npm run check` on every push; the runs before this change passed |
| Open decisions | 3 left (D3 deferred, D5 waiting, D6 facts), plus acceptance of T02 to T05, T09, T16, T17; see [section 5](#5-what-is-next) |

### 3. What is done

#### Gateway API and database (strongest part)

- `POST /api/report` stores a report once; a repeat of the same id returns the **original receipt byte for byte**, whatever the new body says. Bad input is 400 with a reason; storage trouble is 503, never 500.
- `POST /api/assess/:id` (PIN): the AI assessment of one stored report (priority, incident type, confidence, evidence, missing information, related-report suggestions, always "human review required"). Made once per report, served from the database after, safe fallback when AI is off or fails. **Mock provider only; no real model yet.**
- `GET /api/status/:id`, `GET /api/hazards` (one row per street, strongest state, with age), `GET /api/reports` (PIN), `POST /api/verify/:id` (PIN), `POST /api/alert/:id` (PIN, "make this phone ring"), `GET /api/health` (liveness, never touches the database), `GET /api/ready` (database, schema version and ward graph all fine).
- SQLite in WAL mode, `synchronous = FULL`, foreign keys on, schema version 5. An older database file is **refused before any write** and must be moved aside. Every insert and state change writes an audit row (`report_events`) in the same transaction.
- A hazard must name a real street: `edge_id` is a canonical `min-max-key` id **that exists in `public/graph.json`**. Unknown, reversed or malformed ids are refused. If the graph cannot be read the gateway answers 503 instead of accepting unchecked.
- Optional SOS-only profile (`name`, `blood_group`, `age`); a hazard carrying them is refused. `device_id` is never returned to the dashboard.
- Verifier PIN: constant-time compare; a missing, short or placeholder PIN locks every PIN route (401). The PIN is checked before the id is even read.
- Every `/api` response carries `X-Request-Id`. Outages and our own bugs are logged differently (`503 DEFECT <Class> #n` for bugs) while the public 503 body stays the same.
- The service worker never caches `/api/*`; the build fails if that rule is removed (`scripts/check-sw.mjs`).

#### Phone-side modules (logic only, no screens)

- `src/lib/queue.ts`: the one phone store (IndexedDB): device id, reports, hazard list, small meta values. One database per `?phone=A|B|C` so `/demo` iframes do not share a queue. A report is only ever born `saved`.
- `src/lib/sync.ts`: `createSync()` and `startSyncLoop()`. Sends pending reports (a 400/422 refusal from the gateway marks a report `requires_review` instead of resending it forever), reads back their status, copies the hazard list. Only a reply that says `node === "gateway"` can move a report to `gateway`. One run at a time, 5 s per call, stops a run after two failures in a row (a missing answer or a 5xx), runs every 5 s while the gateway answers and every 30 s otherwise, never while the tab is hidden. All network goes through one injectable `gatewayFetch()` seam so `/demo` can simulate a dead radio.
- `src/lib/router.ts` + `src/lib/graph.ts`: Dijkstra over the walking graph. Confirmed hazard = street blocked both ways; reported hazard = cost x3; unknown hazard streets are listed, not ignored; snapping refuses a point more than 150 m from a street; nearest three verified facilities.
- `src/lib/strings.ts`: the five locked state chips in Bangla and English, plus UI labels (Bangla for the UI labels is still pending).
- `src/lib/location.ts`, `src/lib/ward.ts`: accuracy rules (banner over 100 m), accuracy circle, manual pin, ward box.

#### Map and data

- `/` shows the Shyamoli demo ward from a **local OpenStreetMap extract** (295 KB PMTiles, local fonts, English labels). Blue dot and accuracy circle, banner over 100 m, "locating" and "permission refused" banners, long-press drops a manual pin, map build date on screen. Checked in headless Chromium with every non-localhost request blocked: renders in about 1 s, 0 external requests.
- `npm run map` rebuilds the map pack; `npm run graph` rebuilds `public/graph.json` (622 nodes, 856 edges, 54.6 km, one connected network, 105 KB) from the same extract.
- `data/facilities.json`: 3 hospitals, 2 open spaces from OpenStreetMap (phone numbers and Bangla names still to be confirmed by a person).

#### Demo tooling

- `node scripts/seed-demo.mjs` posts 14 simulated reports through the real API (8 SOS, 6 hazards on real streets), every note starts `SIMULATED: `; with `VERIFIER_PIN` set it also acknowledges, confirms, clears and asks one phone to ring. Running it twice adds nothing.

#### Testing and process

- 914 passing tests. Tests were written first and then **checked by deliberately breaking the code**: well over 100 deliberate breakages across the project (counts per check are in `docs/test-log.md`); a breakage that did not turn a test red was treated as a missing test, and most were closed. A few minor survivors from the second T03 review are listed in the test log and still open.
- Two-process test: two Node processes against one SQLite file prove one row and one receipt for duplicates, correct handling of a held lock (waits, or 503 and the retry succeeds), and no half-written report after `kill -9`.
- Hostile reviews of T03 (twice) and of the reliability sprint. Of the sprint's 8 findings, all are now dealt with: 6 fixed in the sprint, the 400-retried-forever problem fixed by D1, and the parallel `offline-queue.ts` deleted.

### 4. Strong and weak points

#### Strong

| Strength | Evidence |
|---|---|
| The rules that must never break are enforced by code and tests, not by good intentions | State machine in one file; `node === "gateway"` check; `/api` never cached (build fails otherwise); hazard states shown with age |
| A retry can never create a second report or a different receipt | Byte-identical receipts; tested with 25 concurrent POSTs, restart-then-retry, and two real processes |
| A crash cannot leave a half-written report | `kill -9` test: integrity check ok, every report has its receipt event |
| Fails closed | Weak PIN locks verifier routes; unreadable graph gives 503 not "accept anything"; old database refused without being touched |
| The map needs no internet | 0 external requests in headless Chromium with every non-localhost request blocked (a simulation, not an unplugged network card) |
| Router checked against hand-worked answers | Six hand-computed paths plus an independent Floyd-Warshall on all 400 node pairs |
| Tests are checked, not just written | Deliberate-breakage checks (see section 3); the in-process tests alone would have missed a real cross-process bug and the two-process test caught it. Bounded: local disk, two processes, simulated clocks |
| Well documented | Plan, decisions, schema history, handoff, per-check test log, and this file |

#### Weak

| Weakness | Why it matters | Where it is tracked |
|---|---|---|
| **No SOS, report, route, dashboard or `/demo` screens** | Nothing can be shown end to end yet; the SOS button on the map links to `/sos`, which is a 404 today | Section 5, UI tasks |
| **Nothing tested on a real phone** | GPS was simulated; PWA install, hotspot, background tabs, touch behaviour are unknown. One long-press on the map missed twice early on and was never explained (17 later tries all worked) | `docs/test-log.md` |
| A rejected report has no screen yet | A 400/422 refusal now stops automatic resending and is kept as `requires_review` (D1), but no screen shows it and no Retry button exists, so to a person it still looks like an amber saved report | `docs/HANDOFF.md`, D1 |
| Shared PIN over plain HTTP, no attempt limiter | Anyone on the hotspot who learns the PIN can verify; guessing is not rate-limited. A limiter would add a 429 that could lock a verifier out mid-demo | Decision D3 |
| Never load-tested | The proposed "100 users at once" target (`docs/AMENDMENT-DRAFT.md`, not yet adopted) has no test. Power loss and network storage are also untested | `docs/test-log.md` |
| Some things only real use will show | IndexedDB surviving a real page refresh or phone restart is tested only with `fake-indexeddb`; a phone with a wrong clock is untested; error bodies carry no request id (correlate with the `X-Request-Id` header) | `docs/test-log.md`, `docs/HANDOFF.md` |
| Map relies on the laptop server | Under the pivot the tiles come from the gateway/laptop; a real phone that loses the server and its cache has no map. A real-phone offline pack is roadmap | Plan section 1b |
| Bangla is thin | Only the five state chips are approved Bangla; the other UI labels show English until T12; no independent Bangla review yet | T12 |
| Facility facts unverified | Hospital phone numbers (two of three missing), Bangla names, and whether the open spaces are fenced need a person to check; no exits listed (T14) | T14 |
| No classifier / AI yet | T13 (separate owner, needs a Groq key) and T18 not started. Invariant 6 ("never show a guess as fact") is design-only until then | T13, T18 |
| Hazard data is "reports", not truth | A road with no reports is not safe. The router only avoids what has been reported or confirmed | Invariant 8 |
| Ward is a neighbourhood box | Shyamoli is a 1.5 x 1.7 km box chosen at the desk from OpenStreetMap, not an official ward boundary | `data/ward.json` |

#### Design choices with trade-offs

| Choice | Pro | Con |
|---|---|---|
| The report UUID is the idempotency key | No extra header or table; trivially safe retries | The phone must generate and keep the id |
| One SQLite file on one gateway | Simple, atomic, no servers to run | One writer; no failover; the file is the only copy |
| Phone polls, gateway never pushes | Works through a flaky hotspot; no "real-time" promise | Up to about 5 s delay |
| Shared PIN for verifiers | Nothing to install or sign in to | No individual identity or audit of who acted |
| Local OSM extract instead of a map service | Works with no internet, no API key | Map data is a snapshot (1 Nov 2026), not live |
| Wire format is snake_case with `{error, reason}` | Already depended on by tests and phone code | Differs from common REST style; a camelCase rewrite was offered and declined (`docs/DECISIONS.md`, 3 Nov) |
| Refuse old database files, no migrations | Cannot silently corrupt or empty data | A schema bump means moving the old file aside |

### 5. What is next

Order matters. Each row says who can pick it up. Do one task at a time ([section 10](#10-rules-for-working-on-this-repo)).

#### Public web version (plan v5), in this order
1. **W2:** the team lead confirms `/quakes` in the browser (`npm run build && npm start`, open `/quakes`); then W2 is ticked in `docs/TASKS.md`.
2. **W3** quake detail and statistics, **W4** emergency screen, **W5** assembly areas (blocked on real facility data, D6), **W6** public tab bar, **W7** browser proof, **W8** "I'm trapped" signal. Full text and "Done when": [docs/TASKS.md](docs/TASKS.md).

Open items for the team lead from the W2 browser check (details in `docs/test-log.md`):
- **Offline reload.** With the whole browser offline, reloading `/quakes` fails, because the service worker caches no pages. A saved copy shows when only the feed is unreachable. A decision is needed before W4 (emergency screen offline) and W7.
- **`CLAUDE.md`** still has an old line, "Demo checks run in `/demo` against that build", which no longer matches plan v5.

The T-task lists below are the earlier directions. They stay as history and as built foundation.

#### Decisions only the team lead can make

D-numbers are this README's own labels: D1 to D4 come from `docs/HANDOFF.md` (its decisions 1, 2, 3, 4), D5 to D7 from the older "Blocked on" list in `docs/PROGRESS-LOG.md` and from the task board. Other items still waiting on a person: the independent Bangla review of the five chips, `docs/AMENDMENT-DRAFT.md`, and the four role names in plan section 7.

| # | Decision | Recommendation |
|---|---|---|
| ~~D1~~ | Report the gateway rejects with 400/422 | **Approved and built, 3 Nov:** derived `delivery_status = requires_review`; kept, visible, out of automatic retries, retried only by `retryAfterReview()`. Still needs label text and a screen |
| ~~D2~~ | `src/lib/offline-queue.ts` | **Done, 3 Nov:** deleted on the team lead's decision (`4d9e2ed`, `docs/DECISIONS.md`). `queue.ts` is the only phone store |
| D3 | PIN attempt limiter | **Deferred until after the demo** (team lead, 3 Nov) |
| ~~D4~~ | Schema version 4, and polling an acknowledged SOS | **Confirmed, 3 Nov** (the polling uses the existing `/api/status/:id` contract) |
| D5 | T18 | **Wait** for T13's classifier contract, unless T18 is needed for an end-to-end demo (team lead, 3 Nov) |
| D6 | Confirm by hand: hospital phone numbers, Bangla names, open-space status, the Bangla ward name; the `cleared` chip colour; proposed dates | **Still blocked** on the team lead |
| D7 | Acceptance | **Partly decided, 3 Nov:** T01 and the backend-hardening work (R4 to R13, request ids, health/ready, concurrency tests, CI, strict edge ids, R7) accepted; T06, T07, T10, T20 not accepted while logic-only. T02 to T05, T09, T16, T17 still await a decision |

#### UI team (the bulk of the remaining work), in this order

1. **T06 screens**: `/sos` (one big button; calls `queue.save`), `/mine` (reports with the five chips from `strings.ts`).
2. **T07 freshness strip**: reads `gateway_last_seen` and `hazards_as_of` from the queue meta; wires `startSyncLoop`.
3. **T08** hazard report screen (tap a road, pick type); needs a small `geo.ts` nearest-street helper (point to segment, 50 m).
4. **T10** Route screen on top of `router.ts` (three nearest facilities, fixed line "Suggested route based on reports up to HH:MM. No route is guaranteed safe.", grey fallback line).
5. **T11** `/dashboard` (PIN): list, markers, SIMULATED label via `isSimulated()`, Acknowledge / Confirm / Clear / Locate buttons.
6. **T12** all text through `strings.ts`, Bangla default with English toggle, `/help`.
7. **T15, T16 (profile), T17 (the ring tone and Stop button)** screens.
8. **T21** `/demo` shell with phone frames and a network switch; **T22** the scripted scenario.

#### Backend / data (small, mostly waiting on decisions)

- Resolve D1; then T18's gateway half once T13 exists.
- T14: add exits and assembly points to `data/facilities.json`; needs a person to verify them from OpenStreetMap.
- Run the Gate 1 browser check once the screens exist; look at the first real GitHub Actions run.
- Re-check the intermittent map long-press on a real touch screen.

### 6. Task board

Full text and "Done when" for each: [docs/TASKS.md](docs/TASKS.md). Status words: **Accepted** (team lead), **Built** (done and tested, awaiting confirmation), **Logic built** (backend/library done, screens still to do), **Not started**, **Cut**.

| Task | What | Status |
|---|---|---|
| T01 | Scaffold, pinned deps | **Accepted** (2 Nov) |
| T02 | State machine and chip texts | Built; acceptance waits on review of plan section 4 |
| T03 | Gateway API and SQLite | Built, audited, reviewed twice, hardened further in the reliability sprint |
| T04 | Map page | Built (headless Chromium, simulated GPS) |
| T05 | Offline map (shrunk by the pivot) | Built |
| T06 | IndexedDB queue and one-tap SOS | Logic built (`queue.ts`); `/sos` and `/mine` screens not started |
| T07 | `sync()` and freshness strip | Logic built (`sync.ts`); strip not started |
| T08 | Hazard report | Not started |
| T09 | Routing graph script | Built |
| T10 | Dijkstra and route screen | Logic built (`router.ts`); screen not started |
| T11 | Verifier dashboard | Not started |
| T12 | Bangla/English strings, help | Chips and some labels done; Bangla for labels and `/help` not started |
| T13 | Classifier | **Replaced** by the AI-triage tasks below (team lead, 3 Nov) |
| T14 | Exits as destinations | Not started (needs desk verification) |
| T15 | Medical ID | Not started |
| T16 | Profile in SOS | Built (gateway and phone side); dashboard column not started |
| T17 | Locate beacon | Built (gateway and phone side); tone, message, Locate button not started |
| T18 | AI triage and brief | **Replaced** by AI-5 and AI-7 below |
| T19 | Local model fallback | Cut from the demo path |
| T20 | Demo data | Logic built (script and API); the SIMULATED label on the dashboard is not started |
| T21 | `/demo` shell | Not started |
| T22 | Scenario | Not started |
| W1 | Public web version: sign-off (plan v5) | **Accepted** (3 Nov) |
| W2 | Earthquake feed, `GET /api/quakes`, `/quakes` list and map | **Built 4 Nov**, browser-checked on the production build against the real USGS feed; awaiting the team lead's confirmation in the browser. Open finding: reloading `/quakes` with the whole browser offline fails, because the service worker caches no pages (see `docs/test-log.md`) |
| W3 to W7 | Quake detail and statistics, emergency screen, assembly areas, public tab bar, browser proof | Not started |
| W8 | "I'm trapped" signal on the emergency screen (added 4 Nov) | Not started |

**AI-triage tasks** (details in `docs/TASKS.md`): AI-1 contract **built**; AI-2 provider boundary + mock **built** (no real model); AI-3 `POST /api/assess/:id` **built**; AI-3b assess on report creation, AI-4 `/report`, AI-5 `/incidents`, AI-6 `/map`, AI-7 `/briefing`, AI-8 browser proof, AI-9 real provider: not started.

Review follow-ups R4 to R13 from the T03 reviews are all fixed or done (R7 = outage-vs-defect log and counter), awaiting the team lead's confirmation. See `docs/TASKS.md`.

### 7. For the UI team: how to build on the backend

The rules that decide your work (full list in [CLAUDE.md](CLAUDE.md)):

1. Only the Save action writes `saved`; only `sync()` writes `gateway`, and only when the reply says `node === "gateway"`.
2. States never move backwards. A network failure changes nothing.
3. The SOS path (map, GPS, save, queue, routing) never depends on the gateway, a model or the internet.
4. The report id is made once (`crypto.randomUUID()`) and reused forever; a retry is the same POST.
5. The service worker never caches `/api/*` (the build checks this).
6. A classifier failure or low confidence shows "unclassified", never a guess as fact (matters once T13 exists).
7. **No UI text may say**: sent, delivered, help is coming, safe route, real-time.
8. Every hazard shows its state **and its age**. "No reports" never means "clear".
9. Only a verifier (PIN) can set `confirmed` or `cleared`; automation can only raise a routing penalty.

Chip text is exact and lives in `src/lib/strings.ts`; do not paraphrase it. Bangla names go in HTML markers and list rows; map tile labels stay English. Namespace storage with `?phone=A|B|C`.

A minimal wiring of a survivor screen (browser only: run it inside an async effect, not at the top of a server component):

```ts
import { openQueue } from "@/lib/queue";
import { createSync, startSyncLoop, browserLoopEnv } from "@/lib/sync";

const phone = new URLSearchParams(location.search).get("phone") ?? undefined;
const queue = await openQueue({ phone });                     // one database per ?phone= name
const sync = createSync({ queue /* , gatewayFetch for /demo */ });
const loop = startSyncLoop({ sync, env: browserLoopEnv() });  // 5 s / 30 s, never while hidden

// SOS button (lat, lon, accuracy_m come from the location code, see src/lib/location.ts):
await queue.save({ kind: "sos", lat, lon, accuracy_m, location_source: "gnss", lang: "bn", app_version: "0.1.0" });
loop.kick();                                                   // send now

// "My reports" list: await queue.list()  ->  state "saved" | "gateway" | "acknowledged" | "confirmed" | "cleared"
// Delivery: deliveryStatus(report) -> "pending" | "at_gateway" | "requires_review"; Retry button: queue.retryAfterReview(id, iso)
// Hazards for the router: await queue.hazards();  freshness: await queue.getMeta("gateway_last_seen")
// Ring request: await queue.pendingLocate()  ->  play a tone, then queue.stopLocate(id, new Date().toISOString())
```

Routing: `parseGraph(json)`, `buildRouter(graph, hazards, { hazards_as_of })`, `snapToNode(graph, lat, lon)` (returns `{ ok: true, node, distance_m }` or `{ ok: false, reason }`; pass `snap.node` on), `nearestFacilities(list, lat, lon)`, then `router.route(fromNode, toNode)` (null means "no route avoids confirmed hazards"; use `shortestIgnoringHazards` for the grey fallback).

### 8. API reference

All JSON, never cached, every response has `X-Request-Id`. PIN routes need header `X-Verifier-Pin`. Any route can answer 503 `{"error":"unavailable"}` (storage or graph trouble: the phone should retry), and an unsupported method gets 405 with an `Allow` header. Full contract: plan section 4.

| Method and path | Auth | Success | Errors |
|---|---|---|---|
| `POST /api/report` | none | 200 receipt `{node, id, state: "received", received_at}`; a repeat returns the same bytes | 400 `{error, reason}` (bad body, bad field, unknown edge); 503 |
| `GET /api/status/:id` | none | `{node, id, kind, state, received_at, locate_requested_at, server_time}` | 400 bad id; 404 |
| `GET /api/hazards` | none | `{as_of, server_time, hazards: [{edge_id, hazard_type, state, received_at, report_count}]}` | 503 |
| `GET /api/reports` | PIN | `{as_of, reports: [...]}` newest first, no `device_id` | 401 |
| `POST /api/verify/:id` | PIN | body `{state: "acknowledged"\|"confirmed"\|"cleared", reason?}` -> `{id, state, state_changed_at}`; repeats change nothing | 401; 400; 404; 409 illegal move; 422 wrong kind |
| `POST /api/alert/:id` | PIN | `{id, locate_requested_at}` (SOS only; repeat returns the first time) | 401; 400; 404; 422 |
| `POST /api/assess/:id` | PIN | `{report_id, report_version, status: "ok"\|"unavailable", assessment, provider, model, prompt_version, failure_reason, attempts, cached, created_at, assessed_at}`; body ignored; with `AI_PROVIDER=off` it answers `unavailable` / `not_configured` and stores nothing | 401; 400; 404; 429 `rate_limited`; 503 |
| `GET /api/health` | none | `{status: "ok"}` (no database) | |
| `GET /api/ready` | none | `{status: "ready", schema_version: 5}` | 503 `{status: "not_ready"}` |

### 9. Run it, check it, rebuild data

Needs Node 22 or newer.

```bash
npm install
cp .env.example .env.local     # set VERIFIER_PIN (8+ chars, not "change-me") and DB_PATH to an absolute path
npm run check                  # type check + lint + tests + production build + service-worker check
npm run build && npm start -- -H 0.0.0.0 -p 3000
node scripts/seed-demo.mjs     # optional: simulated reports (set VERIFIER_PIN too for verifier actions)
```

- Test offline behaviour only against `npm run build && npm start`. `npm run dev` has no service worker.
- `npm test` runs vitest only. The two-process test takes about 10 s.
- `.env.local` holds secrets and is never committed; `.env.example` has placeholders only. Optional `GRAPH_PATH` points the gateway at another graph file.
- A gateway database from an older schema is refused on start: move the file aside (see [docs/SCHEMA.md](docs/SCHEMA.md)).

Rebuild the map pack or the routing graph only when the ward or the OpenStreetMap data changes:

```bash
npm run map path/to/bangladesh-latest.osm.pbf   # first time, from https://download.geofabrik.de/asia/bangladesh.html
npm run map                                     # rebuild from the committed data/ward.osm.pbf
npm run graph                                   # rebuild public/graph.json from the same extract
```

Map tools (osmium, tippecanoe, pmtiles) install without root; osmnx lives in a `.venv` (`python3 -m venv .venv && .venv/bin/pip install -r data/requirements.txt`). Details in `data/build-map.sh` and `data/graph.py`.

### 10. Rules for working on this repo

- Read [CLAUDE.md](CLAUDE.md) first (rules and the nine invariants), then [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md) (section 4 holds the locked contracts) and [docs/TASKS.md](docs/TASKS.md). Read [docs/HANDOFF.md](docs/HANDOFF.md) before touching the backend.
- One task at a time, top to bottom. Write the test first and watch it fail. Never weaken or delete a test to make it pass.
- `npm run check` must be green before every commit. Commit format: `T07: sync loop, 3 queued reports turn blue`. Small commits.
- `src/lib/state.ts` is locked. Chip text, report object, endpoints and the error shape are locked contracts: ask before changing them.
- No new dependency without asking and saying why in one sentence.
- Never commit secrets. Do not mark a task accepted; that is the team lead's decision.
- A task stops at its "Done when" and the team lead confirms it in the `/demo` page. Until `/demo` (T21) exists, show your screen against `npm run build && npm start` and say so in your commit or pull request.
- Pull before you start and tell the team which task you took.
- Update this README (status and next) in the same commit as the work.

### 11. Layout, stack, documents

```text
src/app/          page.tsx and map/ (survivor map), api/* (gateway routes), sw.ts (service worker)
src/middleware.ts request ids for /api
src/lib/          state, db, reports, validate, graph-edges, auth, http, queue, sync, router, graph,
                  location, ward, strings, simulated, map-build; __fixtures__/ (test data, 20-node graph)
public/           manifest, map/ (PMTiles, style, fonts), graph.json, facilities.json, icons
data/             ward.json, ward.osm.pbf, facilities.json, build-map.sh, build-graph.sh, graph.py
scripts/          check-sw.mjs (build gate), seed-demo.mjs
docs/             plan, tasks, decisions, schema, handoff, test log, progress log, screenshots
```

Stack (pinned exactly): Next.js 15.5.28 (App Router), React 19.1.0, TypeScript 5.9.3, Tailwind 4.3.3, better-sqlite3 13.0.3 (WAL), maplibre-gl 6.16.0, pmtiles 4.5.0, idb 8.0.4, serwist and @serwist/next 9.5.13, vitest 5.0.5, fake-indexeddb 6.2.7 (tests only).

| Document | What it is for |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Working rules and the nine invariants |
| [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md) | The plan; section 3 features, section 4 locked contracts, section 6 tests |
| [docs/TASKS.md](docs/TASKS.md) | Ordered tasks with "Done when" |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Decisions and who made them |
| [docs/HANDOFF.md](docs/HANDOFF.md) | Latest backend state, review findings, unresolved decisions |
| [docs/SCHEMA.md](docs/SCHEMA.md) | Database versions and recovery |
| [docs/test-log.md](docs/test-log.md) | Evidence for every check, including what was **not** tested |
| [docs/PROGRESS-LOG.md](docs/PROGRESS-LOG.md) | The old, long README history |
| [docs/AMENDMENT-DRAFT.md](docs/AMENDMENT-DRAFT.md) | Pending proposal (100-user test target, build log) |

### 12. Key dates

Deadline extended to **20 Nov 2026** (team lead, 3 Nov). The dates below are the proposal in plan section 1a and are **not final** until the team lead confirms them.

| Date | Milestone (proposed) |
|---|---|
| 3 to 5 Nov | Gate 1: T04 to T07 (offline core) |
| 6 to 8 Nov | T08 to T11: hazard report, graph, routing with exits, dashboard |
| 9 to 11 Nov | Medical ID, profile in SOS, locate beacon |
| 12 to 14 Nov | AI, demo data, strings and help |
| 15 Nov | Feature freeze |
| 16 to 17 Nov | Tests in `/demo` |
| 18 to 19 Nov | Video, summary, README |
| 20 Nov | Submit |
| 26 Dec | Final onsite |

### 13. Data and attribution

Map and street data: (c) OpenStreetMap contributors, ODbL. The extract is dated 1 Nov 2026 and shown on the map as "Map built <date>". Map fonts are Noto Sans (SIL OFL 1.1, `public/map/glyphs/LICENSE-fonts.txt`). The demo ward is a neighbourhood box in Shyamoli, Dhaka, not an official ward.
