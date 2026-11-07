# QuakeShield

QuakeShield — AI-Powered Disaster Intelligence: turning fragmented emergency information into organised, actionable
rescue intelligence. Multi-hazard: earthquake (Old Dhaka, Buriganga riverfront) is the full demonstration; flood and cyclone are
examples only. Citizens report (anonymous); an authorised organisation's coordinators turn reports into incidents,
verify them and request missions; field responders report progress. AI is advisory and holds no authority. Web only (no native app, no PWA install flow).
One Next.js codebase: `/report` (citizens), `/ops` (coordinators, the product), `/field` (field responders), API at
`/api/*`, `/quakes` (supporting context). In the demo every organisation and team is simulated and labelled so.
What we build: `docs/PRODUCT-DIRECTION-v2.md`. How and when: the Plan v9 block at the top of `docs/TASKS.md` (owner, 7 Nov 2026), Master Plan v8 at the top of `docs/MASTER-PLAN-v3.md`, and `docs/SPEC.md`.
Design reference: the Sismik earthquake tracker, for layout and ideas only. No copied assets, branding or text.
Preliminary submission **Fri 20 Nov 2026, 23:59 BST** (written sections + working prototype link). Final submission **Thu 24 Dec 2026, 24:00 BST**. Feature freeze **Sun 20 Dec 18:00**. Congress Day Sat 26 Dec 2026 (live 3-minute pitch). Owner, 7 Nov (Plan v9).

## Read first, every session
- `docs/MASTER-PLAN-v3.md` — the plan. Section 3 is the feature list, section 4 the locked contracts, section 6 the tests.
- `docs/TASKS.md` — the ordered task list. Work one task at a time, top to bottom. Never skip ahead.
- `docs/SPEC.md` — the specification: non-negotiables N1–N6 (section 0), lifecycles, route dispositions, security, roadmap.
- `GLOSSARY.md` — use its terms exactly (Report, Incident, Link, Mission, Possibly Trapped, ...). `docs/adr/` — decisions.
- `docs/PRODUCT-DIRECTION-v2.md` (what), the "Plan v9" block at the top of `docs/TASKS.md`, Master Plan v8 (top of the plan file) and `docs/SPEC.md` win over all older text, including plan v7 and everything below it.
- Scope: only the Plan v9 tickets (S8a, S8, S8b, S9, S10, S11) before the final submission (Master Plan v8 §3 lists what is out). A real AI provider may process **synthetic, labelled demo data only**; real citizen data never goes to an external AI until a legal review allows it.

## Invariants — never violate, never "improve"
1. Only the Save action writes state `saved`. Only `sync()` writes `gateway`, and only when the response body has `node === "gateway"`.
2. States never move backwards: `saved → gateway → acknowledged | confirmed`. A network failure changes nothing.
3. The emergency screen and saving a report (map, GPS, save, queue, routing) have zero dependency on the model, the gateway, or the internet. Live earthquake data may need the internet; without it the page shows the last copy and its age.
4. Report `id` is `crypto.randomUUID()` at save time and reused forever. A retry is the same POST.
5. `/api/*` is never cached by the service worker.
6. Classifier failure, timeout, or low confidence yields `"unclassified"`, never a guess shown as fact.
7. No UI string says: sent, delivered, help is coming, safe route, real-time. **Exception (S8b; owner, 7 Nov 2026):** the citizen's page may say a team is on the way **only** when a real mission exists for that report's incident and its assigned team has itself marked the mission `en_route`; it names the team. Distance and arrival time are always labelled estimates. Every team update shows its age, and one older than 5 minutes is shown as out of date. When the mission ends the line changes, it does not just disappear: completed → "The team marked this rescue as complete."; aborted → "The team's mission was stopped. Your report is still with the coordinators." Acknowledgement alone never says a team is coming, and "help is coming" stays banned.
8. Every hazard shows its state and age. "No reports" never means "clear".
9. Only a signed-in coordinator can verify, set `confirmed` or `cleared`, link reports, set an incident's priority, or request and approve missions. Automation and AI can only suggest. The public only reports. (Amended from "verifier (PIN)" by the owner, 4 Nov 2026.)
10. Earthquake data always shows its source and when it was fetched. No connection never means "no earthquakes".
11. Every forecast and scenario shows its source and the time it was made. Without a connection: the last copy and its age; no connection never means "no flood risk". The legend always says "Low forecast risk does not mean no flooding." Forecasts and models only suggest; only a signed-in coordinator issues a warning (invariant 9). Risk levels are computed, never written by a language model, and every level shows its reasons. REPLAY (with its original date) and SCENARIO are always labelled. Earthquakes are never forecast: for earthquakes Rokkha shows vulnerability, not prediction. (Plan v10; owner, 7 Nov 2026.)
12. Exposure is shown as counts of mapped things (buildings, hospitals, roads), never as an estimate of people, casualties or money. (Plan v10; owner, 7 Nov 2026.)

## Locked contracts — do not change without asking
- Report object, chip text, gateway states, endpoints, clock rules: `docs/MASTER-PLAN-v3.md` section 4. Approved changes (4 Nov 2026): PIN routes retired, `/api/hazards` coordinator-only, `/api/status/:id` gains `assessment_status`, `/api/submit` returns only the receipt and that status (SPEC §3).
- Every module write takes an `Actor` and checks it itself (N1). AI code may not import `db`, `incidents`, `missions` or `access` (N5).
- `src/lib/state.ts` owns every state transition. Do not edit it without explicit approval in the chat.
- Chip text is exact and lives in one strings file. Do not paraphrase it.

## Working rules
- One task from `docs/TASKS.md` per session. Stop at its "Done when" and wait for me to confirm in the browser (production build) before continuing.
- Write the test first, watch it fail, then implement. Never weaken or delete a test to make it pass.
- No new dependency without asking and saying why in one sentence.
- Secrets only in `.env.local`. Never commit a key. `.env.example` has placeholders only.
- Offline behaviour is tested only against `npm run build && npm start`. Never the dev server; it has no service worker. Demo checks run in `/demo` against that build.
- Commit after each green step. Message format: `T07: sync loop, 3 queued reports turn blue`.
- If a request conflicts with this file or the plan, stop and ask. Do not guess, do not pick the "reasonable" option.
- Do not add features that are not in `docs/TASKS.md`, even small ones, even if they seem obviously useful.

## Stack (pinned; do not upgrade without asking)
Next.js 15 (App Router), TypeScript, Tailwind, better-sqlite3 (WAL mode), maplibre-gl, pmtiles, idb, @serwist/next + serwist, vitest.
`next.config.ts` must have `serverExternalPackages: ["better-sqlite3"]`.

## Layout
```
src/app/              page.tsx, report/, ops/ (from incidents/), field/, quakes/, map/, api/* (api/ops/* signed in), sw.ts
src/lib/              db.ts (SQLite), state.ts (transitions), queue.ts (IndexedDB), sync.ts, router.ts, geo.ts, quakes.ts (earthquake feed), strings.ts
public/map/           style.json, glyphs/, areas/<id>/ (area.pmtiles, build.json, graph.json; S8a)
public/               facilities.json (deferred: routing), sw.js (built)
data/                 areas/<id>.json (bbox) + areas/<id>.osm.pbf, build-area.sh (osmium, tippecanoe, osmnx)
docs/                 MASTER-PLAN-v3.md, TASKS.md, test-log.md, eval.md
```

## Commands
- `npm run dev` — UI layout work only. Service worker is off.
- `npm run build && npm start -- -H 0.0.0.0 -p 3000` — the only way to test offline behaviour and browser checks. `-H 0.0.0.0` is only needed if another device must reach it.
- `npm test` — vitest. Must be green before every commit.
- `npm run area -- <id> [--fetch]` — build one area's map pack and street graph into `public/map/areas/<id>/` (S8a). `--fetch` first downloads the area's box from the Overpass API.

## Public earthquake pages (built under plan v5; supporting context under plan v6)
- Earthquake feed: USGS GeoJSON first, EMSC second, others roadmap. Fetched server-side by `GET /api/quakes`; the device keeps the last copy. Say "latest" or "updated HH:MM", never "real-time".
- Magnitude uses circle size, the number and its own purple scale. Red, orange and yellow still mean priority only; no green anywhere.
- Public pages are light by default and follow the device setting.
- Status message wording is "I'm OK" / "আমি ঠিক আছি", never "safe".

## Things that will waste a day (already researched; see plan §5)
- Service workers need HTTPS or a browser flag on real phones. Not needed for the laptop demo (`localhost` is a secure context). Real-phone testing is roadmap.
- Hotspot and gateway-device choice (spike S2) are roadmap. The demo does not use a hotspot.
- Same-origin iframes in `/demo` share IndexedDB. Always namespace by `?phone=A|B|C`, or two phones share one queue and one `device_id`.
- MapLibre glyph URL in `style.json` must be local (`/map/glyphs/...`) or labels vanish offline.
- Bangla text in map tiles renders badly. Bangla names go in HTML markers and list rows; tile labels stay English.
- osmnx 2.x: `graph_from_bbox(bbox=(west, south, east, north))`. Edge ids are undirected: `min(u,v)-max(u,v)-key`.
- `/api/hazards` returns one row per edge with the strongest state. The phone replaces its whole hazard list in one IndexedDB transaction.
