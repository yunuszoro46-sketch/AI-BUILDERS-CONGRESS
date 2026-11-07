# Rokkha (রক্ষা)

*Formerly QuakeShield. The repository, code identifiers and test ids keep the old name.*

**AI-Powered Disaster Intelligence** (AI Builders Congress, Climate Shield challenge): turning fragmented emergency
information into organised, actionable rescue intelligence. Multi-hazard: an earthquake in Old Dhaka (Buriganga riverfront) is the full
demonstration; flood and cyclone are examples

Citizens report emergencies in Bangla, English or both. Rokkha organises those reports into **incidents** with an
uncertainty-aware AI assessment. A coordinator of an authorised organisation verifies them and requests missions from
rescue teams, field responders report progress, and every step is recorded with who did it. **The AI is advisory and
holds no authority.** In the demonstration every organisation and team is **simulated and labelled so**; no agency
uses Rokkha.

> **Current direction: [Product Direction v2](docs/PRODUCT-DIRECTION-v2.md) (what) and Master Plan v8 (how; top of
> [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md))**, owner, 4 Nov 2026. Specification: [docs/SPEC.md](docs/SPEC.md).
> Tickets S4–S11: top block of [docs/TASKS.md](docs/TASKS.md). Vocabulary: [GLOSSARY.md](GLOSSARY.md). Decisions: [docs/adr/](docs/adr/).
> Sections 4–7 below still describe what is **built today** (plan v6 work); the slice changes them ticket by ticket.

*Last updated: 7 Nov 2026, after S8a (any area: Old Dhaka main, Shyamoli second, `npm run area`). Update this file in the same commit as any task that changes what is done or what is next.*

## Contents

1. [Status at a glance](#1-status-at-a-glance)
2. [How it works](#2-how-it-works)
3. [Run it](#3-run-it)
4. [What is done](#4-what-is-done)
5. [What needs to be done](#5-what-needs-to-be-done)
6. [Known limitations](#6-known-limitations)
7. [Pages and API](#7-pages-and-api)
8. [Rules for working on this repo](#8-rules-for-working-on-this-repo)
9. [Code layout, stack and documents](#9-code-layout-stack-and-documents)
10. [Data and attribution](#10-data-and-attribution)

## 1. Status at a glance

| Item | Status |
| --- | --- |
| Direction | **Plan v10 (Rokkha, flood first)** with the compressed schedule (owner, 7 Nov 2026; [DECISIONS](docs/DECISIONS.md), top of [TASKS](docs/TASKS.md)). Feni is the main flood area, Old Dhaka the earthquake and waterlogging area. [docs/SPEC.md](docs/SPEC.md) holds the non-negotiables N1–N6, the architecture, lifecycles and security. |
| Next task | Owner's browser check of **F1.5**, **M2** and **M-E** (built 7 Nov, committed locally). F1 accepted 7 Nov. |
| Automated checks | `npm run check` is green: type check, lint (0 warnings), **85 test files, 1517 tests**, production build, service-worker check. GitHub Actions runs it on every push to `main`; the latest runs passed. |
| AI | **A deterministic mock only.** No real model is connected. Gemini is planned as an isolated task after AI-8. |
| Database | SQLite, WAL, schema version **7** (fresh, ADR 0005). Any older file is refused untouched; move it aside. |
| Deadlines | **Preliminary** submission **Fri 20 Nov 2026, 23:59 BST** (written sections + working prototype link). **Final** submission **Thu 24 Dec 2026, 24:00 BST** (demo link, repo, 3–5 min video, tool/MCP disclosure, prompt library, data and AI provenance). Feature freeze **Sun 20 Dec 18:00**. Congress Day **Sat 26 Dec 2026** (live 3-minute pitch). |

## 2. How it works

```text
/report  (a resident taps "Report an emergency here", or writes a note and taps the map)
   |  saved on the phone first (IndexedDB, queue.ts): "Saved on this phone…"
   |  sync loop (sync.ts), while the page is open and online:
   |  POST /api/report -> validate -> save once (id = idempotency key) -> receipt {node: "gateway", …}
   |  only that receipt moves the phone's copy on: "Received by the Rokkha server at HH:MM"
   v
after the response (next/server after(), src/lib/auto-assess.ts)
   provider (mock) -> validate -> unsafe-claim screen -> confidence floor -> stored, or "unavailable" with a reason
   v
/ops  (coordinators): incidents, reports, people counts, AI suggestions (advisory), missions, history
   "Mark report as seen" -> the citizen's page: "A coordinator has seen your report"
   request a simulated team -> /field (that team's responders) -> completion approved by a coordinator
```

Words used here:

- **Assessment:** the AI's structured view of one report. It has an incident type, a priority, a confidence, evidence, missing information, possible related reports, a recommended human action, and `requires_human_review` (always true).
- **Mock:** the deterministic stand-in for a model (`src/lib/ai/mock.ts`).
- **Review status:** the human workflow: `submitted → assessment_generated → review_pending → human_reviewed → action_noted → closed`. It is separate from the report's delivery `state`, which `src/lib/state.ts` owns.
- **Unavailable:** the AI could not give a usable answer. The report stays saved and visible, and a human reads it directly.

## 3. Run it

Needs Node 22 or newer.

```bash
npm install
cp .env.example .env.local
#   DB_PATH=/absolute/path/to/quakeshield.db   (must be absolute)
#   AI_PROVIDER=mock                           (off = no assessment at all; gemini/groq answer "not_implemented")
npm run check                                  # type check + lint + tests + build + service-worker check
npm run build && npm start                     # open http://localhost:3000  (redirects to /report)
node scripts/seed-demo.mjs --assess            # optional: 14 SIMULATED reports, each assessed by the mock (no verifier actions)
npm run eval                                   # run the 30-report evaluation set through the active provider -> docs/eval.md
npm run users                                  # demo accounts (set SEED_COORDINATOR_PASSWORD and SEED_RESPONDER_PASSWORD in .env.local); sign in at /login
npm run demo:reset                             # stop the server first: keeps the old demo database, starts a fresh one with the users and the Old Dhaka seed
npm run area -- old-dhaka                      # rebuild one area's map pack + street graph (add --fetch to download its box from OSM first)
```

- **Browser checks** always run against `npm run build && npm start`, never `npm run dev`.
- **Environment:** `.env.local` is never committed. Set `SEED_COORDINATOR_PASSWORD` and `SEED_RESPONDER_PASSWORD` there, then `npm run users`. `AI_MAX_PER_MINUTE` caps AI calls (default 20).
- **Old database:** a file from schema 5 is upgraded on start. Any other old version must be moved aside ([docs/SCHEMA.md](docs/SCHEMA.md)).
- **Try the citizen flow:** open `/report`, tap the map, write a note (Bangla, English or both) and save. The status reads "Saved on this phone…" and then "Received by the Rokkha server at HH:MM". Sign in as a coordinator, open `/ops`, find the report and press "Mark report as seen"; the citizen's page then says a coordinator has seen it.
- **Try offline:** with the production build, cut the network (DevTools → Offline) and save a report: it stays "Saved on this phone…" and turns "Received…" only after the network is back and the page is open.
- **Try the AI failure path:** restart with `AI_PROVIDER=off`. Reports still save; `/ops` says the assessment is unavailable.

## 4. What is done

Status words: **Accepted** means the owner confirmed it in the browser. **Built** means it is done and tested, waiting for that confirmation. **Logic only** means the library exists but has no screen.

### Delivery slice (done so far)

| Ticket | What | Status |
| --- | --- | --- |
| S0 | Plan v7, spec, glossary, ADRs, audit, research, review | **Done** 4 Nov |
| S1 | Accounts (coordinator, field responder), sessions (HttpOnly cookie, hashed token, 12 h), `/login`, CSRF origin allow-list, login backoff, seeded simulated users (`npm run users`) | Built 4 Nov, awaiting confirmation |
| S2 | Fresh schema 7; incidents with link / unlink / merge / reopen, lifecycle, verification, coordinator priority, one append-only history; `/api/ops/*`, `/ops` | Built 4 Nov, awaiting confirmation |
| S3 | Every route's disposition and the cleanup: PIN routes, the public incident feed and manual assess retired (410); verify and hazards behind the coordinator session; citizens get only their own report's status (`route-inventory.test.ts`); PWA install files and 119 unused strings removed | Built 4 Nov, awaiting confirmation ([cleanup record](docs/CLEANUP-2026-11-04.md)) |
| S4 | People counts per source (never added up), conflicts flagged, coordinator-verified counts, AI-suggested vs coordinator priority | Built 4 Nov, awaiting confirmation |
| S5 | AI assessment with uncertainty and summary, evidence must quote the report, hedge-aware mock, suggestions a coordinator accepts or rejects, 30-report eval (`npm run eval`) | Built 4 Nov, awaiting confirmation |
| S6 | Rescue missions with simulated teams, `/field` for responders, mission controls on `/ops`, rescued counts kept apart | Built 4 Nov, awaiting confirmation |
| S7 | Citizen flow: 999 box, one-tap report with per-report location consent, map or form, saved on the phone first and synced while the page is open, honest status lines, "Mark report as seen" on `/ops` | Built 4 Nov, awaiting confirmation |
| S7.1 | "Remove from this phone" for received reports (the server keeps them); the phone's unused hazard store removed (IndexedDB v2, reports kept); a start-up race between two server processes fixed | Built 4 Nov, awaiting confirmation |
| S8 | Map-first `/ops` on Old Dhaka: 250 m report grid, hazards, landmarks in English and Bangla, legend and layer switches, AI marks, SIMULATED bases | Built 7 Nov (part 1 confirmed) |
| S8b | The citizen sees the team: on the way, estimated distance and time, age of the update, map, "Signal the team" (flash, tone, vibration), arrived, complete or stopped; `/field` signal alert, GPS or SIMULATED walk, "Found: N people" | Built 7 Nov, awaiting confirmation |
| S9a-1 | Flood risk (forecast) per 250 m cell for 24/48/72 h from Open-Meteo GFS + GloFAS, baseline susceptibility, report boost, layer on `/ops`, REPLAY of Cyclone Remal's forecast (26 May 2024) | Built 7 Nov, awaiting confirmation |
| F1.5 | The forecast missed Feni: upstream rain not forecast either; REPLAY compares the forecast at the time with the rain that fell (ERA5); ADR 0006 | Built 7 Nov, awaiting confirmation |
| M2 | Flood map: HAND extents (Copernicus DEM), stage table, building risk, time slider with Play, 2D/3D buildings, impact strip, model drop-in | Built 7 Nov, awaiting confirmation |
| M-E | SOS surge detection: rule, card on Do this next, red outline on the map | Built 7 Nov, awaiting confirmation |
| F1 | Feni, the main flood area: area pack, `/ops` opens on Feni (Old Dhaka selectable), REPLAY of the forecast issued 19 Aug 2024 (rain only; every cell Low), 12 SIMULATED Feni reports, Feni team bases, `/report` on the citizen's area (or `DEMO_AREA`) | Accepted 7 Nov |

### AI assessment (kept from plan v6)

- **Contract** (`src/lib/assessment.ts`): validator, safe fallback, confidence floor 0.6, unsafe-claim screen (English and Bangla).
- **Provider boundary** (`src/lib/ai/`): timeout, bounded retries, allow-listed prompt, deterministic mock, off by default.
- **Storage** (`src/lib/assessments.ts`): once per report version, at most 3 attempts, throttle.
- **Automatic run after the save** (`src/lib/auto-assess.ts`, AI-3b, accepted): never throws, failures recorded with a reason, catch-up of missed reports.

### Foundation

- **Saving a report:** saved once, with its UUID as the idempotency key; a repeat returns the original receipt byte for byte. Tested with concurrent POSTs and two real OS processes on one SQLite file, including `kill -9` mid-write.
- **Database:** SQLite in WAL mode, `synchronous = FULL`; each change and its history row in one transaction; history tables append-only, enforced by the database.
- **Errors:** 400 with a reason for bad input; 503 (never 500) for storage trouble; outages and our own bugs logged separately; `X-Request-Id` on every `/api` response.
- **Hazard reports** must name a real street of an area graph (`public/map/areas/<id>/graph.json`).
- **Phone queue:** `/report` saves to IndexedDB (`queue.ts`) and the sync loop (`sync.ts`) delivers to `POST /api/report`; states change only through the locked `state.ts`.
- **Deferred, owner to decide** ([cleanup record](docs/CLEANUP-2026-11-04.md)): the walking router (`router.ts`) and facilities data.

### Earthquake context (supporting)

| Task | What | Status |
| --- | --- | --- |
| W2 | `GET /api/quakes`: the USGS GeoJSON month feed, trimmed to 14 days, with a 5 s timeout and the last good copy kept. `/quakes` has a list/map toggle, a magnitude filter, the source and "updated HH:MM", and a copy saved on the device | Built |
| W3 | `/quakes/[id]` detail: magnitude, place, Dhaka and UTC time, depth, coordinates, distance after "Use my location", a USGS link and a small map. The Statistics view counts per Dhaka day and per magnitude band in plain accessible SVG | Built |

## 5. What needs to be done

Plan v9, strictly in order, one ticket at a time; each ends with the owner's browser confirmation. Dates approved 7 Nov. Full
"Done when" for each: the top block of [docs/TASKS.md](docs/TASKS.md). Details: [docs/SPEC.md](docs/SPEC.md) §8.

| # | Ticket | Day |
| --- | --- | --- |
| S0 | Approval applied, docs committed | **done** 4 Nov |
| S1 | Accounts, sessions, login, `Actor` kinds, simulated organisations | **built** 4 Nov, awaiting confirmation |
| S2 | Fresh schema 7, incidents, links, lifecycles, timeline, verification | **built** 4 Nov, awaiting confirmation |
| S3 | Every route's disposition, `/api/ops/*`, citizen sees only own status, cleanup | **built** 4 Nov, awaiting confirmation |
| S4 | People counts per source, conflicts, coordinator-verified count, AI-suggested vs coordinator priority | **built** 4 Nov, awaiting confirmation |
| S5 | Individual incident intelligence: uncertainty, summary, hedge-aware mock, suggestions, 30-report eval | **built** 4 Nov, awaiting confirmation |
| S6 | Missions with simulated teams, `/field` | **built** 4 Nov, awaiting confirmation |
| S7 | Citizen flow: SOS, consent, 999 line, offline queue with honest wording | **built** 4 Nov, awaiting confirmation |
| S7.1 | Remove a received report from the phone, queue cleanup, start-up race fixed | **built** 4 Nov, awaiting confirmation |
| S8a | Any area: `data/areas/<id>.json`, one build per area, area switcher on `/ops`; Old Dhaka (main) and Shyamoli (second) | **built** 7 Nov, awaiting confirmation |
| S8 | First the "in response after all missions aborted" fix; then the dark ops map on Old Dhaka: Buriganga, Bangla + English landmarks, incidents by priority, teams, 250 m grid of possibly trapped, estimated lane access, ghats, opening zoom, AI "Do this next" | **built** 7 Nov (part 1 confirmed) |
| S8b | Citizen sees the team (team, distance, ETA as estimates; Signal button; how the mission ended). Invariant 7 amended 7 Nov | **built** 7 Nov, awaiting confirmation |
| S9 | AI v2: deeper analysis, disaster-level and coordination intelligence, real provider for synthetic data, flood/cyclone examples, a "before" risk layer per grid cell | Mon 16 – Wed 18 Nov |
| — | Deploy: free cloud VM + HTTPS (backup: laptop + Cloudflare Tunnel) | by Thu 19 Nov |
| — | **Preliminary submission** (written sections + prototype link) | **Fri 20 Nov 23:59 BST** |
| S10 | Old Dhaka demo scenario with replay/reset | after 20 Nov |
| S11 | End-to-end proof, review, **freeze 18:00** | by **Sun 20 Dec** |
| — | Stabilization and final package | 21 – 23 Dec |
| — | **Final submission** | **Thu 24 Dec 24:00 BST** |
| — | Congress Day, live 3-minute pitch | Sat 26 Dec |

**Open inputs:**

- non-code tickets NC1–NC6 (TASKS): business model one-pager, NRB advisor, CloudCamp mentor request, a second eval labeller, Bangla for the new citizen strings, an AI-use log for the prompt library;
- the cloud VM account for the deploy ticket (free tier).

**Not before 24 Dec** (the platform list in SPEC §8):

- a real AI provider, also gated on counsel review of PDPA s.29;
- photos;
- retention and anonymisation;
- register export;
- the offline field queue;
- the admin UI;
- the Dhaka-wide map;
- PostgreSQL + PostGIS;
- drones and mesh networks.

**Legal questions for counsel** are listed in SPEC §4.

## 6. Known limitations

| Limitation | Why it matters |
| --- | --- |
| The AI is a deterministic keyword mock | It reads Bangla and English keywords and lowers confidence for hedges, but does not read meaning. No real model has been evaluated (S9). |
| Teams and missions are simulated | No real dispatch. Team positions come from the field phone's GPS switch or a labelled SIMULATED walk, only while en route. An incident whose missions were all aborted stays "in response" (owner decision pending). |
| Reports leave the phone only while `/report` is open | No background delivery. The page says so, and browsers can clear saved data; it says to call 999 if it matters. |
| No photos | Not in the slice; a bounded upload endpoint is on the platform list. |
| Login backoff is per username | Route handlers cannot see the client address; set `TRUST_PROXY=1` only behind a real proxy. |
| Nothing tested on a real phone | All checks ran in headless Chromium against the production build; network failures were simulated. |
| Two area maps: Old Dhaka (main) and Shyamoli (second) | Neighbourhood boxes, not official wards. `/report` shows Old Dhaka only (a device location works anywhere). The facilities list covers Shyamoli only and still needs a person to verify it. |

## 7. Pages and API

| Page | For | What it does |
| --- | --- | --- |
| `/` | — | Redirects to `/report` |
| `/report` | Citizens (no account) | 999 box; one-tap report (location only after the tap, for that report); or map pin / map centre / location, text in any language, type, people. Lists this phone's reports and their status; a received report can be removed from the phone (the server keeps it). No AI content |
| `/login` | Coordinators, field responders | Sign in and out; shows role, organisation and team (all simulated in the demo) |
| `/ops` | Coordinators | Incident list and panel: reports, AI suggestion (labelled advisory), link / unlink, verify, dismiss / resolve / close, priority, history with names. S8 makes it map-first |
| `/field` | Field responders | Their own team's missions (simulated): what reporters said, where, the next step (acknowledge → on the way → on site → report completion with a rescued count), history |
| `/incidents` | — | Redirects to `/ops` (the old public workspace is retired) |
| `/quakes`, `/quakes/[id]` | Public | Latest USGS earthquakes (14 days), list, map, statistics, detail |

Every API response is JSON with `Cache-Control: no-store` and an `X-Request-Id`. An unsupported method gets 405 with an `Allow` header. A storage problem gets 503 `{"error":"unavailable"}`; retry the same request. `route-inventory.test.ts` lists every route and who may call it.

| Method and path | Who | Answer |
| --- | --- | --- |
| `POST /api/submit` | anyone | `{receipt, assessment_status}` (`pending` for a new report). The assessment runs after the response. A repeat of the same id returns the same receipt. 400 `invalid_report` |
| `POST /api/report` | anyone | Queue-path save: receipt `{node, id, state: "received", received_at}`; a repeat gives the same bytes |
| `GET /api/status/:id` | whoever holds the report id | `{node, id, kind, state, received_at, locate_requested_at, assessment_status, server_time}`; never another report, a location, a note or AI content |
| `GET`/`POST`/`DELETE /api/session` | coordinators, field responders | sign in (401 wrong, 429 back off), who am I, sign out; writes need an allowed `Origin` |
| `GET /api/ops/incidents`, `GET /api/ops/incidents/:id` | coordinator | work list (reopened first); one incident with reports, AI state per report and the history |
| `POST /api/ops/incidents/:id/link`, `/verify`, `/status`, `/priority`; `POST /api/ops/reports/:id/unlink` | coordinator | incident actions; every one states what it expects (stale → 409) |
| `POST /api/ops/incidents/:id/people` | coordinator | S4: record a verified count `{condition, min, max (null = or more), note}`; append-only; reports' counts stay beside it |
| `POST /api/ops/suggestions/:id/decision` | coordinator | S5: accept or reject one AI suggestion `{decision, note?}`, once; accepting runs the normal link / priority write under the coordinator's name |
| `POST /api/ops/incidents/:id/missions`, `GET /api/ops/teams` | coordinator | S6: request a simulated team `{team, brief}`; the incident moves to in_response |
| `GET /api/ops/flood?area=&mode=live\|replay\|observed` | coordinator | S9a: flood risk (forecast) per 250 m cell for now/24/48/72 h with reasons, sources and times, and the HAND water level (M2); REPLAY of a saved past forecast; `observed` (F1.5) the rain that fell (ERA5) |
| `GET /api/ops/surges?area=` | coordinator | M-E: unusual SOS surges per 250 m cell now, with the rule |
| `GET /api/ops/missions`, `POST /api/ops/missions/:id/updates` | coordinator; responder of the assigned team | S6: list (a responder sees only their team's); one step `{to, expected_from, rescued?, note?}` — approve and abort are coordinator-only |
| `POST /api/ops/missions/:id/position` | responder of the assigned team; coordinator | S8b: the team's position while en route `{lat, lon, source: "gps" \| "simulated"}` |
| `POST /api/signal/:id` | anyone with the report id | S8b: the person signals the team on its way to their report (only while en route or on site) |
| `POST /api/ops/reports/:id/verify` | coordinator | report delivery state: `acknowledged` (SOS), `confirmed` / `cleared` (hazard), through `state.ts` |
| `GET /api/ops/hazards` | coordinator | hazards per street with state and age |
| `GET /api/quakes` | anyone | `{source: "USGS", source_url, fetched_at, stale, quakes}`; 503 `feed_unavailable` when no copy exists (never an empty list) |
| `GET /api/health`, `GET /api/ready` | anyone | liveness; readiness `{status: "ready", schema_version: 7}` |

Retired in S3 (they answer 410 Gone): `/api/reports`, `/api/verify/:id`, `/api/alert/:id`, `/api/assess/:id`, `/api/incidents`, `/api/incidents/:id`, `/api/hazards`. See [docs/CLEANUP-2026-11-04.md](docs/CLEANUP-2026-11-04.md).

Full contracts: plan section 4 in [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md) and [docs/SCHEMA.md](docs/SCHEMA.md).

## 8. Rules for working on this repo

The full rules are in [CLAUDE.md](CLAUDE.md). The ones you will hit:

- **Order:** read `CLAUDE.md`, `docs/PRODUCT-DIRECTION-v2.md`, Master Plan v8 and the top block of `docs/TASKS.md`. Do **one task at a time, top to bottom**, and stop at its "Done when" until the owner confirms it in the browser.
- **Tests first:** write the test and watch it fail. Never weaken or delete a test to make it pass. `npm run check` must be green before every commit.
- **Commits:** use the format `S4: people counts and conflicts`, push to `main`, and update this README in the same commit.
- **Locked:**
  - `src/lib/state.ts`, the report object, the chip texts and the endpoints and clock rules in plan section 4.
  - The `IncidentAssessment` contract is extended only as decided (one contract).
  - No new dependency without asking.
- **AI safety:**
  - Output must pass the validator, the unsafe-claim screen and the 0.6 floor.
  - Failure means "unavailable" with the safe fallback, never a guess.
  - The AI never confirms, clears, dispatches or merges.
  - Keys live in `.env.local` on the server only.
- **Words never on screen:** sent, delivered, help is coming, safe route, real-time (one exception from S8b: a team named as on the way only after it marked its own mission en route; see CLAUDE.md invariant 7), "AI verified", "building safe". Use "I'm OK", never "safe", for status messages.
- **Colour:** red, orange and yellow mean priority only, and every marker also carries a letter. Magnitude uses its own purple scale. No green.

## 9. Code layout, stack and documents

```text
src/app/report/        citizen page (999, one-tap report, form, this phone's reports)
src/app/ops/  src/app/field/  src/app/login/   coordinator workspace, team page, sign-in
src/app/quakes/        earthquake list, map, statistics, [id] detail
src/app/map/           shared MapLibre component (ward map, markers, picker)
src/app/api/*          route handlers (see section 7)
src/lib/assessment.ts  contract, validator, unsafe screen, floor        src/lib/ai/        provider boundary + mock
src/lib/assessments.ts storage, once per version, throttle, cap         src/lib/auto-assess.ts  after-save run, catch-up, state
src/lib/after-response.ts  the one seam around next/server after()      src/lib/missions.ts  missions, teams
src/lib/db.ts          SQLite, schema 7                                src/lib/reports.ts save + receipt
src/lib/incidents.ts   incidents, links                                src/lib/strings.ts all UI text (en, bn)
src/lib/quakes.ts, quake-feed.ts, quake-stats.ts, quake-view.ts         earthquake feed, stats, labels
src/lib/report-view.ts helpers for /report                              src/lib/state.ts   delivery states (locked)
public/map/            style, local fonts, world outline; areas/<id>/ map pack + street graph (S8a)
data/                  map/graph/world build scripts and sources         scripts/seed-demo.mjs  simulated reports
design-system/quakeshield/  design rules and tokens                     docs/              plan, tasks, decisions, logs
```

**Stack**, pinned exactly; ask before upgrading:

- Next.js 15.5.28 (App Router), React 19.1.0, TypeScript 5.9.3
- Tailwind 4.3.3
- better-sqlite3 13.0.3
- maplibre-gl 6.16.0, pmtiles 4.5.0
- idb 8.0.4
- serwist and @serwist/next 9.5.13 (to be removed with the PWA)
- vitest 5.0.5, fake-indexeddb 6.2.7

| Document | What it is for |
| --- | --- |
| [CLAUDE.md](CLAUDE.md) | Working rules and the ten invariants |
| [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md) | Plan v6 at the top; older plans below as history; section 4 has the locked contracts |
| [docs/TASKS.md](docs/TASKS.md) | Ordered tasks with "Done when"; the top block is current |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Every decision, who made it and why |
| [docs/SCHEMA.md](docs/SCHEMA.md) | Database versions and the 5 → 6 migration |
| [docs/test-log.md](docs/test-log.md) | Evidence for checks, including what was **not** tested |
| [docs/HANDOFF.md](docs/HANDOFF.md) | Backend detail and review findings (phone-era) |
| [docs/eval.md](docs/eval.md) | AI evaluation (out of date; refresh in AI-5/AI-8) |
| [design-system/quakeshield/MASTER.md](design-system/quakeshield/MASTER.md) | Colours, type, components, page rules |
| [docs/PROGRESS-LOG.md](docs/PROGRESS-LOG.md) | Full history, including the previous README word for word |

## 10. Data and attribution

- **Map and street data:** © OpenStreetMap contributors, ODbL. The extract is dated 1 Nov 2026.
- **World outline:** Natural Earth (public domain).
- **Earthquake data:** USGS Earthquake Hazards Program (public domain).
- **Map fonts:** Noto Sans (SIL OFL 1.1, `public/map/glyphs/LICENSE-fonts.txt`).
- **Design:** the Sismik earthquake tracker was a layout reference only. No assets, branding or text were copied.
