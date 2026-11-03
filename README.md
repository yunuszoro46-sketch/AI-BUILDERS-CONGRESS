# QuakeShield

**AI-assisted earthquake incident triage for Dhaka** (AI Builders Congress, Climate Shield challenge).

After an earthquake, reports arrive in messy Bangla, English and mixed language: incomplete, emotional, inconsistent.
QuakeShield turns each report into a structured, explainable, uncertainty-aware assessment. A responder can then decide
what to review first. **The AI is advisory. A trained human decides.** QuakeShield never confirms safety, diagnoses
injuries, dispatches anyone or merges reports by itself.

*Last updated: 4 Nov 2026, after AI-4. Update this file in the same commit as any task that changes what is done or what is next.*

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
| Direction | **Plan v6: AI incident triage is the product** (project owner, 4 Nov 2026). See the top of [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md) and the top block of [docs/TASKS.md](docs/TASKS.md). The public earthquake pages are supporting context. |
| Next task | **AI-5 Incident intelligence** (see [section 5](#5-what-needs-to-be-done)). AI-4 is built and waiting for browser confirmation. |
| Automated checks | `npm run check` is green: type check, lint (0 warnings), **60 test files, 1059 tests**, production build, service-worker check. GitHub Actions runs it on every push to `main`; the latest runs passed. |
| AI | **A deterministic mock only.** No real model is connected. Gemini is planned as an isolated task after AI-8. |
| Database | SQLite, WAL, schema version **6**. A version 5 file is upgraded in place; any other version is refused untouched. |
| Deadline | Submission **Thu 20 Nov 2026**. Final onsite **Sat 26 Dec 2026**. No dated milestones are set under plan v6. |

## 2. How it works

```text
/report  (a resident writes "ধানমন্ডিতে বিল্ডিং কাঁপছে, ৩ তলায় মানুষ আটকা পড়ছে মনে হয়", taps the map)
   |  POST /api/submit  -> validate -> save once (id = idempotency key) -> receipt
   |                       answers at once: { receipt, assessment: { status: "pending" } }
   v
after the response (next/server after(), src/lib/auto-assess.ts)
   provider (mock) -> validateAssessment -> unsafe-claim screen -> confidence floor 0.6
   -> stored once per report version, or "unavailable" with a reason + safe fallback
   -> timeline events: submitted, assessment_generated | assessment_unavailable, review_pending
   v
/incidents  (responder workspace: map, priority queue, filters, detail panel, timeline)
   human review: POST /api/incidents/:id/review  (mark reviewed, note, next action, close)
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
npm run build && npm start                     # open http://localhost:3000  (redirects to /incidents)
node scripts/seed-demo.mjs --assess            # optional: 14 SIMULATED reports, each assessed by the mock
```

- **Browser checks** always run against `npm run build && npm start`, never `npm run dev`.
- **Environment:** `.env.local` is never committed. `VERIFIER_PIN` is only needed for the older PIN routes. `AI_MAX_PER_MINUTE` caps AI calls (default 20).
- **Old database:** a file from schema 5 is upgraded on start. Any other old version must be moved aside ([docs/SCHEMA.md](docs/SCHEMA.md)).
- **Try the AI path:** open `/report`, write a mixed Bangla-English note, pin a location and save. You see "Report saved. The automated assessment is being prepared." and then "Assessment available for human review". Then open `/incidents`.
- **Try the failure path:** restart with `AI_PROVIDER=off`. The report still saves, and the page says the assessment is unavailable.

## 4. What is done

Status words: **Accepted** means the owner confirmed it in the browser. **Built** means it is done and tested, waiting for that confirmation. **Logic only** means the library exists but has no screen.

### AI triage (the product)

| Task | What | Status |
| --- | --- | --- |
| AI-1 | `IncidentAssessment` contract, validator, safe fallback, confidence floor 0.6, unsafe-claim screen (English and Bangla) — `src/lib/assessment.ts` | Built |
| AI-2 | Provider boundary: timeout (8 s), bounded retries (2 per run), prompt builder with an allow-list of fields, deterministic mock, off by default — `src/lib/ai/` | Built |
| AI-3 | `POST /api/assess/:id` (PIN), `assessments` table, once per report version, at most 3 attempts in all, throttle — `src/lib/assessments.ts` | Built |
| Slice 1, 2 | `POST /api/submit` (no PIN), `GET /api/incidents`, `/report`, map-first `/incidents` workspace (queue, filters, clustering, hazard lines, legend, detail panel, `/incidents#<id>` deep link), design system in `design-system/quakeshield/` | Built, browser-checked |
| T1 | Schema 6: `reports.review_status`, append-only `incident_events` timeline (the database refuses UPDATE and DELETE), 5 → 6 migration with backfill — `src/lib/review.ts` | Built |
| T2 | `GET`/`POST /api/incidents/:id/review`: mark reviewed, add note, set next action, close. Transitions are checked on the server (400/404/409); the AI assessment is never changed | Built (**no auth yet**, see T3) |
| AI-3b | The assessment runs **after** the submit response. It never throws, failures are recorded with a reason, a run also catches up to 2 missed reports, and `GET /api/incidents/:id` reports `assessment_status` (pending / ok / unavailable) | **Accepted** 4 Nov |
| AI-4 | `/report` states are honest: "Saving…" until the server answers, then saved → pending → available / unclassified / unavailable, always with the advisory line. The language is read from the text, a keyboard-only path pins the map centre, a retry reuses the same id | Built 4 Nov, **waiting for confirmation** |

### Foundation (reliable backend, kept from earlier directions)

- **Saving a report:** a report is saved once, and its UUID is the idempotency key. A repeat returns the original receipt byte for byte, even if the body changed. This is tested with 25 concurrent POSTs and with two real OS processes on one SQLite file, including `kill -9` mid-write.
- **Database:** SQLite runs in WAL mode with `synchronous = FULL`. Each change and its audit row are written in one transaction.
- **Errors:** bad input gets 400 with a reason. Storage trouble gets 503 and is never a 500. Outages and our own bugs are logged and counted separately.
- **Every response:** each `/api` response carries an `X-Request-Id`. `GET /api/health` reports liveness, and `GET /api/ready` checks the database, schema and graph. The service worker never caches `/api/*`, and the build fails if that rule is removed.
- **Hazard reports** must name a real street of the ward graph (`public/graph.json`, 622 nodes, 856 edges).
- **Built for the phone version, future capability, not in the demo path:**
  - PIN verifier routes
  - the IndexedDB queue (`queue.ts`)
  - the sync loop (`sync.ts`)
  - the hazard-aware walking router (`router.ts`, Dijkstra, checked against Floyd-Warshall)
  - the locate beacon
  - the SOS profile fields
  - the seed script

### Earthquake context (supporting)

| Task | What | Status |
| --- | --- | --- |
| W2 | `GET /api/quakes`: the USGS GeoJSON month feed, trimmed to 14 days, with a 5 s timeout and the last good copy kept. `/quakes` has a list/map toggle, a magnitude filter, the source and "updated HH:MM", and a copy saved on the device | Built |
| W3 | `/quakes/[id]` detail: magnitude, place, Dhaka and UTC time, depth, coordinates, distance after "Use my location", a USGS link and a small map. The Statistics view counts per Dhaka day and per magnitude band in plain accessible SVG | Built |

## 5. What needs to be done

Work strictly in this order, one task at a time ([docs/TASKS.md](docs/TASKS.md) has each task's "Done when").

1. **Confirm AI-4** in the browser (owner).
2. **AI-5 Incident intelligence** (the biggest slice):
   - Add `uncertainty: string[]` and `summary: string` to the **one** `IncidentAssessment` contract. This touches the validator, the unsafe screen, prompt version `triage-v2` and a schema 7 in-place migration.
   - Make the mock **hedge-aware**. Today "maybe people trapped, not sure" and "আগুন লাগছে কিনা জানি না" come out urgent at 0.8 confidence. Hedge words should lower confidence and be listed as uncertainty, and evidence should keep the whole clause.
   - Add a **"Why this assessment?"** panel: evidence, what is uncertain, what is missing, the next human check.
   - **Related-report suggestions** should show distance, time apart, the shared type or wording and "review before linking". Never auto-merge.
   - **T3:** protect the review routes with `COORDINATOR_PASSPHRASE`, set on the server and stored in an httpOnly sameSite cookie. Public reporters never see a login. Tests cover 401 and 403.
   - **T4:** review controls and a timeline in the detail panel, with AI and human content visibly separate.
3. **AI-6 Map for triage:**
   - Priority markers carry letters, not colour alone.
   - "Unverified" and "human-reviewed" labels.
   - Selecting on the map and in the list stays in sync.
   - No safe-area claims.
4. **AI-8 Judge-ready browser proof:**
   - A messy Bangla/mixed report is saved, then assessed.
   - The proof shows evidence, uncertainty, missing information, a related suggestion, the map and a human review.
   - It also shows a **simulated** AI failure falling back.
   - Screenshots go into `docs/test-log.md`.
5. **Only after AI-8:** a real provider (Gemini first) as an isolated task, behind the existing provider boundary.
   - The key stays server-side only; fall back to the mock on any failure.
   - Record eval numbers for mock and Gemini side by side in `docs/eval.md`.

**Housekeeping (approved or open, small):**

- **Remove the PWA from the active demo (approved, not done).** That means the manifest link, `sw.ts`, the Serwist wrapper and dependencies, `scripts/check-sw.mjs` in the build, and the related tests. Do it as its own commit.
- Label the phone-era modules (`auth.ts` PIN routes, `queue.ts`, `sync.ts`, `router.ts`, `simulated.ts`, `useGeolocation.ts`) as future capability in their header comments.
- **Decision needed:** `docs/MASTER-PLAN-v3.md` gained 471 lines by mistake in commit `95cbb85`. Keep them or revert them.
- `docs/eval.md` is out of date; refresh it in AI-5/AI-8.
- Bangla for UI labels: only the five state chips have approved Bangla. Every other label has `bn: null` in `src/lib/strings.ts`.
- `GET /api/incidents`, `GET /api/incidents/:id` and `POST /api/submit` are public with no auth. That is fine for a laptop demo; decide before any public deployment.

**Scope freeze (plan v6), not now:**

- **Out of scope:** real Gemini before AI-8, a local model, `/briefing`, automatic dispatch, building-safety prediction, early warning, sensors, an SOS PIN, a native app, a PWA install flow, mesh/LoRa/SMS claims, a medical ID, a chatbot, auto-merging and a landing page.
- **Parked as roadmap:** W4–W8 (emergency screen, places, public tab bar, "I'm trapped").

## 6. Known limitations

| Limitation | Why it matters |
| --- | --- |
| The AI is a deterministic keyword mock | It reads Bangla and English keywords but not meaning. It does not lower confidence for hedges yet (AI-5) and sometimes cuts evidence mid-sentence. No real model has been evaluated. |
| No `uncertainty` or `summary` field yet | Uncertainty is only implied by confidence and missing information until AI-5 extends the contract. |
| The review API has no auth | Anyone who can reach the server can mark reviewed or close. T3 fixes this. |
| No review buttons in the UI | Review exists as an API only (T2). The UI is T4. |
| No photos | The backend has no image field. A bounded upload endpoint is roadmap. |
| Reports cannot be edited | Only report version 1 is ever assessed. Storage keeps one row per version, so history works once edits exist. |
| `POST /api/report` (phone path) does not start an assessment | Those reports are picked up by the catch-up on the next `/api/submit`. |
| Nothing tested on a real phone | All checks ran in headless Chromium against the production build; network failures were simulated. |
| Offline cold load of `/quakes/[id]` fails | The service worker only precaches built pages. With the page open, losing the network keeps the copy and shows a stale banner. |
| The basemap stays light in dark mode | It is a cosmetic issue. |
| The demo ward is a neighbourhood box in Shyamoli | It is not an official ward. Facility phone numbers and Bangla names still need a person to verify them. |

## 7. Pages and API

| Page | For | What it does |
| --- | --- | --- |
| `/` | — | Redirects to `/incidents` |
| `/report` | Public | Report an incident: map pin, location or map centre, text in any language, category, people. Shows progress and the assessment state. No login. |
| `/incidents` | Responders | Map-first workspace: priority queue, filters, detail panel (priority, verification, what happened, where, why, uncertain, missing, related, next human step, original report, timeline) |
| `/quakes`, `/quakes/[id]` | Public | Latest USGS earthquakes (14 days), list, map, statistics, detail |

Every API response is JSON with `Cache-Control: no-store` and an `X-Request-Id`. An unsupported method gets 405 with an `Allow` header. A storage problem gets 503 `{"error":"unavailable"}`; retry the same request.

| Method and path | Auth | Answer |
| --- | --- | --- |
| `POST /api/submit` | none | `{receipt, assessment}`. For a new report `assessment` is `{report_id, report_version, status: "pending"}`; a repeat returns the stored assessment. The assessment runs after the response. 400 `invalid_report`. |
| `GET /api/incidents` | none | `{as_of, incidents}`: most urgent first; each has `assessment`, `assessment_status`, `assessment_failure` and `review_status`. Never a device id or profile. |
| `GET /api/incidents/:id` | none | `{as_of, incident}`, the same shape. 400 bad id, 404. |
| `GET`/`POST /api/incidents/:id/review` | **none yet (T3)** | GET `{incident_id, review_status, events}`. POST `{action: mark_reviewed\|add_note\|set_next_action\|close, actor, note?}`. 400 invalid, 404, 409 illegal transition. |
| `POST /api/assess/:id` | PIN | Runs or returns the stored assessment. 429 `rate_limited`. |
| `GET /api/quakes` | none | `{source: "USGS", source_url, fetched_at, stale, quakes}`. 503 `feed_unavailable` when no copy exists (never an empty list). |
| `POST /api/report` | none | Phone-path save: a receipt `{node, id, state: "received", received_at}`; a repeat gives the same bytes. |
| `GET /api/status/:id`, `GET /api/hazards` | none | Phone path: report state; hazards per street with their state and age. |
| `GET /api/reports`, `POST /api/verify/:id`, `POST /api/alert/:id` | PIN | Phone-era verifier routes (future capability). |
| `GET /api/health`, `GET /api/ready` | none | Liveness; readiness `{status: "ready", schema_version: 6}` |

Full contracts: plan section 4 in [docs/MASTER-PLAN-v3.md](docs/MASTER-PLAN-v3.md) and [docs/SCHEMA.md](docs/SCHEMA.md).

## 8. Rules for working on this repo

The full rules are in [CLAUDE.md](CLAUDE.md). The ones you will hit:

- **Order:** read `CLAUDE.md`, then plan v6 and the top block of `docs/TASKS.md`. Do **one task at a time, top to bottom**, and stop at its "Done when" until the owner confirms it in the browser.
- **Tests first:** write the test and watch it fail. Never weaken or delete a test to make it pass. `npm run check` must be green before every commit.
- **Commits:** use the format `AI-5: hedge-aware mock, uncertainty field`, push to `main`, and update this README in the same commit.
- **Locked:**
  - `src/lib/state.ts`, the report object, the chip texts and the endpoints and clock rules in plan section 4.
  - The `IncidentAssessment` contract is extended only as decided (one contract).
  - No new dependency without asking.
- **AI safety:**
  - Output must pass the validator, the unsafe-claim screen and the 0.6 floor.
  - Failure means "unavailable" with the safe fallback, never a guess.
  - The AI never confirms, clears, dispatches or merges.
  - Keys live in `.env.local` on the server only.
- **Words never on screen:** sent, delivered, help is coming, safe route, real-time, "AI verified", "building safe". Use "I'm OK", never "safe", for status messages.
- **Colour:** red, orange and yellow mean priority only, and every marker also carries a letter. Magnitude uses its own purple scale. No green.

## 9. Code layout, stack and documents

```text
src/app/report/        public report form
src/app/incidents/     responder workspace (Workspace, FilterPanel, IncidentDetail, useIncidents)
src/app/quakes/        earthquake list, map, statistics, [id] detail
src/app/map/           shared MapLibre component (ward map, markers, picker)
src/app/api/*          route handlers (see section 7)
src/lib/assessment.ts  contract, validator, unsafe screen, floor        src/lib/ai/        provider boundary + mock
src/lib/assessments.ts storage, once per version, throttle, cap         src/lib/auto-assess.ts  after-save run, catch-up, state
src/lib/after-response.ts  the one seam around next/server after()      src/lib/review.ts  review status + timeline
src/lib/db.ts          SQLite, schema 6, migration                      src/lib/reports.ts save + receipt
src/lib/incidents.ts   responder feed                                   src/lib/strings.ts all UI text (en, bn)
src/lib/quakes.ts, quake-feed.ts, quake-stats.ts, quake-view.ts         earthquake feed, stats, labels
src/lib/report-view.ts helpers for /report                              src/lib/state.ts   delivery states (locked)
public/map/            ward PMTiles, style, local fonts, world outline   public/graph.json  ward walking graph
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
