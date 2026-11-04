# Proposed amendment: public web version (3 Nov 2026)

> **Historical (4 Nov 2026).** Kept as a record; it does not describe the current system. Current direction: plan v7 in `docs/MASTER-PLAN-v3.md` and `docs/SPEC.md`.

Status: **approved by the team lead, 3 Nov 2026 ("approve"), with every proposal below as written.** Applied to `CLAUDE.md`, plan v5 (top of `docs/MASTER-PLAN-v3.md`) and `design-system/quakeshield/MASTER.md` in task W1.
Decision record: `docs/DECISIONS.md`, entry "Public web version". Tasks: `docs/TASKS.md`, section "Public web version (W1–W7)".

## What was decided (team lead, 3 Nov 2026)
1. **Web only.** A native app is not possible now. QuakeShield is a website (it already is: Next.js, no app-store build).
2. **Online, offline as fallback.** The site may use the internet when it has it (live earthquake feeds). Reports still save on the device and queue when there is no connection.
3. **Audience: the public.** The coordinator workspace (`/incidents`, review timeline, AI triage) is already built and stays in the repo, but it is no longer the focus.
4. **Design reference:** the Sismik earthquake tracker screenshots (layout and some features; ideas only, no copied assets, branding or text).
5. **Features wanted:** earthquake map + list, emergency screen, nearby assembly areas, earthquake detail + statistics.

## Edits to CLAUDE.md (applied)
- **Intro:** "Offline-first earthquake SOS and hazard app" → "Public earthquake web app for Dhaka: live earthquake map, emergency screen, nearby assembly areas and hazard reports. Uses the internet when available; reports and the emergency screen keep working offline."
- **Invariant 3** stays, reworded: "The emergency screen and saving a report have zero dependency on the model, the gateway or the internet. Live earthquake data may need the internet; without it the page shows the last copy and its age."
- **New invariant 10:** "Earthquake data always shows its source and when it was fetched. No connection never means no earthquakes."
- **Invariant 7** stays (banned: sent, delivered, help is coming, safe route, real-time). The feed is "latest", "updated HH:MM", never "real-time".
- **Layout:** add `src/app/quakes/`, `src/app/emergency/`, `src/app/places/`, `src/lib/quakes.ts`.
- **Stack:** unchanged. Feeds use built-in `fetch`; charts are plain SVG. No new dependency.

## How each feature fits the rules
| Feature | Data source | Offline behaviour | Rule to watch |
|---|---|---|---|
| W2 Earthquake map + list | USGS GeoJSON feed via a server route `GET /api/quakes` (EMSC second) | Last good copy kept on the device with its fetch time | Source + age always visible (inv. 8, new 10); not "real-time" |
| W3 Earthquake detail + stats | Same feed (depth, magnitude, time, distance from you) | Same as W2 | Charts are counts only, no risk predictions |
| W4 Emergency screen | None: `tel:999`, `sms:` link with GPS, local save | Works fully offline | No "sent", no "help is coming"; button says "Open SMS with my location" |
| W5 Assembly areas nearby | `public/facilities.json` (offline file) | Works fully offline | Never "safe area"; shows verified date. D6 (verified numbers, names) still blocks real data |
| W6 Public hazard report | Existing queue + sync | Existing offline queue | Unchanged invariants 1, 2, 4 |

## Questions answered (team lead approved each proposal)
1. **Colours.** The design system says red/orange/yellow mean priority only and bans green. Earthquake magnitude needs its own scale. Proposal: magnitude shown by circle size and the number, on a separate purple scale; assembly markers stay blue, not green as in Sismik.
2. **Light or dark.** Sismik is light; our design system is dark by default. Proposal: public pages light by default, following the system setting.
3. **"I'm OK" status message.** Sismik has "I'm Safe". Our wording rules forbid "safe". Proposal: "I'm OK" / "আমি ঠিক আছি". The chip strings are locked, so this needs your OK.
4. **Who confirms hazards** for the public version (invariant 9). Proposal: keep the existing verifier path; the public only reports.
5. **Feeds besides USGS and EMSC** (Sismik lists seven more). Proposal: USGS first, EMSC second, others roadmap.
6. **Plan files.** `docs/MASTER-PLAN-v3.md` now holds v3, the v4 scope override and the AI-first scope. Proposal: write a short Master Plan v5 section at the top for the public web version once these answers are in.
