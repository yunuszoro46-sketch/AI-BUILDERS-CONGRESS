# QuakeShield

Offline-first earthquake SOS and hazard app for one Dhaka ward (AI Builders Congress, Climate Shield challenge).

After a big quake the phone network is usually down. QuakeShield lets a person save an SOS on their phone, send it to a local **gateway** (a laptop or hotspot phone with no internet) when in range, and lets volunteer **verifiers** confirm reports and road hazards on a dashboard.

One Next.js project holds all three parts:

| Part | Where | Who uses it |
|---|---|---|
| Survivor app (PWA) | `/` | People in the ward |
| Gateway API | `/api/*` | Runs on the gateway device |
| Verifier dashboard | `/dashboard` | Volunteers (PIN) |

## Current status

> Updated after every task. Last update: 2 Nov 2026, after T02 corrections.

**Stage:** Gate 1, offline core (due 2 Nov). 2 of 7 tasks built; T01 still pending explicit confirmation.
**Working on:** nothing in progress. T02 is committed but not accepted: acceptance is held until T01 is confirmed and the contract is reviewed (see "Blocked on").
**Next up:** T03, the gateway API and SQLite.

### Tasks

Full list with "Done when" for each: [docs/TASKS.md](docs/TASKS.md).

| Task | What | Status |
|---|---|---|
| T01 | Scaffold, pinned deps, `/api/hazards` stub | Built, tests and build green. Awaiting confirmation |
| T02 | State machine (`src/lib/state.ts`) and chip texts | Committed. Automated tests green. **Acceptance pending T01 confirmation and final contract review** |
| T03 | Gateway API and SQLite | Not started |
| T04 | Map page | Not started. Needs ward bbox and a phone |
| T05 | Offline pack (service worker, PMTiles) | Not started |
| T06 | IndexedDB queue and one-tap SOS | Not started |
| T07 | `sync()` and freshness strip | Not started. Finishing it passes Gate 1 |
| T08 | Hazard report | Not started |
| T09 | Routing graph script | Not started |
| T10 | Dijkstra and route screen | Not started |
| T11 | Verifier dashboard | Not started |
| T12 | Bangla and English strings, help page | Not started |
| T13 | Classifier (separate branch, separate owner) | Not started |

### Done so far

- T02 (committed, not yet accepted): `transition(current, event)` in `src/lib/state.ts`, a branched lifecycle (SOS: saved, gateway, acknowledged. Hazard: saved, gateway, confirmed, cleared) with 4 events (gateway_receipt, acknowledge, confirm, clear). Repeating an event returns the same state; every other pair throws. Five chips in Bangla and English in `src/lib/strings.ts`. The contract is in plan section 4. It checks lifecycle legality only: report kind, authorisation and receipt evidence must be validated by the caller. 86 tests pass; type check and build pass; `npm run lint` fails, but only on the generated `public/sw.js`, and it fails the same way at the T01 commit.
- T01: Next.js 15 app builds and serves. `GET /api/hazards` returns `{"as_of": "...", "hazards": []}`. Service worker is set up and never caches `/api/*`.

### Not built yet

Everything a user would see: the map, SOS button, offline queue, sync, status chips, hazard reports, routing, dashboard, translations and classifier.

### Blocked on

- Team lead to explicitly confirm T01. T02 is not recorded as accepted until then.
- Final contract review of plan section 4 ("State machine contract") by the team lead.
- Independent Bangla usability review of the five chip texts. The current Bangla is the initial approved product copy.
- A decision on the `cleared` chip colour (none assigned yet).
- `npm run lint` fails on generated `public/sw.js` (same at T01). Not fixed.
- Team lead to decide on [docs/AMENDMENT-DRAFT.md](docs/AMENDMENT-DRAFT.md) (100-user test target, build log).
- Hand tasks from the top of `docs/TASKS.md`, which need a real phone and a walk of the ward:
  - Chrome flag set on 2 test phones (spike S1)
  - Gateway device chosen (S2)
  - 10-minute Wi-Fi hold test (S3)
  - `data/ward.json` (ward bounding box)
  - `data/facilities.json` (3 hospitals, 2 open spaces)
  - Four role names in the plan, section 7

### Key dates

| Date | Milestone |
|---|---|
| 2 Nov | Offline core (T01–T07) |
| 6 Nov | Stretch decision |
| 8 Nov | Feature freeze |
| 10 Nov | Working model: tests T1–T14 run on real phones |
| 12 Nov | Video and one-page summary |
| 13 Nov | Submit (portal deadline 15 Nov 12:00) |
| 26 Dec | Final onsite |

## Run it

Needs Node 22 or newer.

```bash
npm install
cp .env.example .env.local     # then set VERIFIER_PIN
npm test
npm run build && npm start -- -H 0.0.0.0 -p 3000
```

- `npm run dev` is for layout work only. The service worker is off there, so never test offline behaviour on it.
- To open the app from a phone, use the laptop's IP on port 3000. Service workers on plain HTTP need the Chrome flag `unsafely-treat-insecure-origin-as-secure` on each test phone.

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
src/lib/    db, state machine, queue, sync, router, geo, strings
public/     manifest, map files, graph.json, facilities.json
data/       ward.json and map/graph build scripts
docs/       plan, tasks, test log, eval, amendment draft
```

## Map data

Map data will come from OpenStreetMap (c) OpenStreetMap contributors. Attribution and license details will be added with the map build scripts.
