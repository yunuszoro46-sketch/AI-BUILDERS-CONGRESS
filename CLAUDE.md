# QuakeShield

Public earthquake web app for Dhaka: live earthquake map, emergency screen, nearby assembly areas and hazard reports.
Web only (no native app). Uses the internet when available; the emergency screen and saving a report keep working offline.
One Next.js codebase: public site at `/` (opens `/quakes`), API at `/api/*`, coordinator workspace at `/incidents` (built, no longer the focus).
Current direction: plan v5 at the top of `docs/MASTER-PLAN-v3.md` and `docs/AMENDMENT-PUBLIC-WEB.md` (team lead, 3 Nov 2026).
Design reference: the Sismik earthquake tracker, for layout and ideas only. No copied assets, branding or text.
Deadline extended to Thu 20 Nov 2026 (the team lead's 3 Nov decision; freeze and test dates are proposed in plan §1a, not final). Final onsite Sat 26 Dec 2026.

## Read first, every session
- `docs/MASTER-PLAN-v3.md` — the plan. Section 3 is the feature list, section 4 the locked contracts, section 6 the tests.
- `docs/TASKS.md` — the ordered task list. Work one task at a time, top to bottom. Never skip ahead.
- Plan v5 (top of the plan file) and the "Public web version" block in `docs/TASKS.md` win over all older text, including plan §1a, §1b and the "Pivot overrides" block.

## Invariants — never violate, never "improve"
1. Only the Save action writes state `saved`. Only `sync()` writes `gateway`, and only when the response body has `node === "gateway"`.
2. States never move backwards: `saved → gateway → acknowledged | confirmed`. A network failure changes nothing.
3. The emergency screen and saving a report (map, GPS, save, queue, routing) have zero dependency on the model, the gateway, or the internet. Live earthquake data may need the internet; without it the page shows the last copy and its age.
4. Report `id` is `crypto.randomUUID()` at save time and reused forever. A retry is the same POST.
5. `/api/*` is never cached by the service worker.
6. Classifier failure, timeout, or low confidence yields `"unclassified"`, never a guess shown as fact.
7. No UI string says: sent, delivered, help is coming, safe route, real-time.
8. Every hazard shows its state and age. "No reports" never means "clear".
9. Only a verifier (PIN) can set `confirmed` or `cleared`. Automation can only raise a routing penalty. The public only reports.
10. Earthquake data always shows its source and when it was fetched. No connection never means "no earthquakes".

## Locked contracts — do not change without asking
- Report object, chip text, gateway states, endpoints, clock rules: `docs/MASTER-PLAN-v3.md` section 4.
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
src/app/              page.tsx (opens /quakes), quakes/, emergency/, places/, report/, incidents/, mine/, api/*, sw.ts
src/demo/             scenario.ts (typed demo steps), recorded AI fixtures
src/lib/              db.ts (SQLite), state.ts (transitions), queue.ts (IndexedDB), sync.ts, router.ts, geo.ts, quakes.ts (earthquake feed), strings.ts
public/map/           ward.pmtiles, style.json, glyphs/
public/               graph.json, facilities.json, manifest.json
data/                 ward.json (bbox), build scripts (osmium, tippecanoe, osmnx)
docs/                 MASTER-PLAN-v3.md, TASKS.md, test-log.md, eval.md
```

## Commands
- `npm run dev` — UI layout work only. Service worker is off.
- `npm run build && npm start -- -H 0.0.0.0 -p 3000` — the only way to test offline behaviour and browser checks. `-H 0.0.0.0` is only needed if another device must reach it.
- `npm test` — vitest. Must be green before every commit.
- `npm run graph` — rebuild `public/graph.json` from `data/ward.osm.pbf`.

## Public web version (plan v5)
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
