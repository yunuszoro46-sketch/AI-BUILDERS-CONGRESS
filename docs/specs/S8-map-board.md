# QuakeShield S8 — Map-First Rescue Operations Board (brief v2, 7 Nov 2026)

You are the lead engineer continuing QuakeShield. Implement S8: turn `/ops` into one map-first workspace where a
coordinator sees reports, incidents, hazards and rescue missions together and knows what to decide next.

This is a focused milestone, not a redesign. Reuse what exists. At the end of S8, stop. Do not start S8b or S9.

## 0. Current state (verify before acting)

- Built and pushed to GitHub: S0–S7.1, Plan v9 (`221f7fd`, `a13104f`) and **S8a any-area (`0d5e97a`)**.
- Areas: `data/areas/old-dhaka.json` (**main demo area**) and `data/areas/shyamoli.json` (second area that proves
  any-area). `/ops` already has an area switcher with the map and opens on Old Dhaka.
- `/ops` already refreshes the incident list and the open incident every 5 s. `/field` every 10 s.
- **There is no 250 m grid yet.** It is built in this ticket (section 4).
- `scripts/seed-demo.mjs` seeds SIMULATED reports for Shyamoli only. Old Dhaka has no demo reports yet.
- Invariant 7 was amended for S8b (team on the way). S8 does not touch the citizen page.
- Known bug to fix first: an incident stays "in response" after all its missions are aborted.

Read `CLAUDE.md`, the Plan v9 block in `docs/TASKS.md`, `docs/SPEC.md`, the ADRs, `src/app/ops/page.tsx`,
`src/app/map/MapView.tsx`, and the incident, mission and hazard modules and routes before changing anything.
Write a short plan, then proceed without asking for ordinary implementation decisions. If a requirement would
break an invariant, stop and report the conflict.

Git: commit locally after `npm run check` is green and the browser checks pass. **Push only when I say "push".**
Preserve untracked `.claude/` and `skills-lock.json`. No secrets, database files or env files in commits.

## 0b. How to work: skills

This file is the spec. It lives at `docs/specs/S8-map-board.md` and is committed before any code.

- **`tdd`**: every behaviour change in this spec goes red → green → refactor at a seam: the lifecycle fix,
  the "Do this next" ordering, the nearest-free-team suggestion, the grid cell states, the seed area option.
  Test behaviour through public interfaces, not internals. UI-only layout work does not need a unit test;
  it is checked in the browser (section 9).
- **`diagnosing-bugs`**: use it for the "stays in response after all missions are aborted" bug only if the
  cause is not obvious after reading the lifecycle code, and for any regression that appears during S8.
- **`code-review`**: after part 1 and again after part 2, review since the fixed point `0d5e97a` (S8a), with
  this file as the spec source. Fix genuine findings only; don't expand scope for style.
- Don't use `prototype`, `wayfinder`, `to-tickets` or `implement-spec` for S8. This spec is already small and
  ordered; extra planning skills and parallel subagents would spend tokens without moving the demo forward.
- Run the typechecker and single test files often; run `npm run check` once at the end of each part.

## 1. Product objective

From one screen, a coordinator answers:

1. Where are reports coming from?
2. Which incidents need attention, and in what order?
3. What is known, unknown or unverified?
4. Where are rescue missions operating, and in what state?
5. **What should I decide next?**

The map is the geographic interface to the existing workflows, not decoration.

## 2. Build order — two parts, stop after part 1

### Part 1: the heart (stop and show me after this)

1. **Fix:** an incident whose missions are all aborted must leave "in response" according to the existing
   lifecycle rules. Test first.
2. **Incidents on the map:** markers by priority. The coordinator's priority wins; otherwise the AI-suggested one,
   labelled "AI suggested". Selecting a marker or a list row selects the same incident.
3. **Missions on the map and in the panel:** shown at their incident's location, with the team name and the
   current state from the existing lifecycle (requested, acknowledged, en route, on site, awaiting completion
   approval, completed, aborted). Every team is labelled SIMULATED. No invented positions or GPS.
4. **"Do this next" list** beside the map: the incidents that need a coordinator decision, in a deterministic
   order (priority, then waiting time). Each card shows what, why ("6 reports, 2 sources, conflict on people
   count, waiting 14 min"), how sure (the existing AI confidence and uncertainty, labelled AI), and ONE primary
   action button for the next step (review, verify, decide an AI suggestion, request a mission, approve
   completion). For "request a mission", pre-select the nearest free SIMULATED team by straight-line distance,
   labelled "suggested: nearest free team"; the coordinator still confirms. No automatic actions.
5. **Live feel:** a new report or a mission state change appears on the map and the list within about 5 s
   without reloading. Reuse the existing polling; only add server push if polling cannot do it.
6. **Minimal Old Dhaka demo data:** extend `seed-demo.mjs` with an area option and 8–12 SIMULATED reports in
   real Old Dhaka lanes (Bangla, English and Banglish notes; at least one building with several reports and a
   people-count conflict). Same rules as the Shyamoli seed. The full scenario is S10, not now.

### Part 2: the look

7. **The 250 m grid** (section 4).
8. **Hazards** as their own overlay (section 5).
9. **The Buriganga as a filled blue area** (from OSM water polygons in the area pack), and landmark labels in
   Bangla and English as HTML markers (Lalbagh Fort, Chawkbazar, Ahsan Manzil, Sadarghat if inside the box,
   ghats). Use OSM `name:bn` where present; otherwise English only. Never invent a Bangla name.
10. **Legend and layer toggles** (grid, incidents, hazards, missions, landmarks).
11. **Opening view:** a short zoom from Dhaka to the selected area. One animation, skipped if the user prefers
    reduced motion.

If time runs short, part 2 items are cut from the bottom up. Part 1 is never cut.

## 3. Layout

- **Desktop (1280 px):** map dominant; "Do this next" and the incident list in a side panel; the selected item's
  details in a panel or drawer without leaving the page.
- **Mobile (390 px):** map and list as tabs or stacked; no horizontal scrolling.
- Details for a selected incident: id, location, type, lifecycle, coordinator priority, linked reports, people
  counts by source with conflicts, the AI assessment with its limits ("Why this assessment?"), missions, recent
  history. Keep reported, AI-inferred, verified and unknown visibly distinct.
- Reuse the existing incident and mission actions and their permission checks. Show only actions the current
  actor can perform. A field responder never sees coordinator controls.

## 4. The 250 m grid (new, deterministic, no AI)

- Fixed 250 m cells over the selected area's box, computed the same way every time.
- Each cell shows one of three states:
  1. **No reports**
  2. **Reports, not field-assessed** (with the number of reports and the latest report time)
  3. **Field-assessed** (only when a real field observation exists; with its time)
- The legend always shows, word for word: **"No reports does not mean no survivors."**
- Never sum unverified people counts. Never estimate population or survivors. No AI values in the grid.
- If a limitation exists (for example, reports near a cell edge), document it in one line rather than adding
  precision.

## 5. Layers stay separate

Grid (report coverage), incidents (coordinator lifecycle), hazards (existing hazard data), missions (simulated
teams), landmarks. Each has its own legend entry. Never combine them into one severity score. Simulated items are
always labelled SIMULATED.

## 6. Visual design

Serious, calm, legible, consistent with `design-system/quakeshield`. Dark ops map. Red, orange and yellow mean
priority only. Neutral colours for ordinary states. No decorative charts, KPI cards without a definition, heavy
gradients, glass effects or tiny labels. Keyboard reachable, visible focus, screen-reader labels, never
colour-only meaning.

## 7. Non-goals

The citizen page (that is S8b), team movement or GPS, automated dispatch, new AI models (S9), the risk layer
(S9), a full scenario generator (S10), new auth, new database architecture, 3D maps, mesh, drones. No new
dependency unless essential; justify it in one sentence first.

## 8. Engineering rules

Tests first for real behaviour changes; no tests just to raise the count. Preserve every invariant, actor
permission, append-only history and the AI import boundary. Don't modify unrelated code. Docs: update the S8
entry in `docs/TASKS.md` and add one short line to `docs/DECISIONS.md` if a decision was made. Nothing more.

## 9. Verification

- `npm run check` green.
- Production build in the browser, at 1280 and 390 px: coordinator sees the board; a field responder sees no
  coordinator controls; an anonymous browser gets nothing from `/api/ops/*`.
- Part 1 end-to-end: send an SOS from `/report` in one window; it appears on the `/ops` map and list within
  ~5 s; the coordinator opens it from "Do this next", requests a mission with the suggested team; `/field`
  accepts and sets en route and on site; `/ops` shows each change without reloading.
- Area switch still works; the citizen page is unchanged.
- The `code-review` skill since `0d5e97a` with this spec (Standards + Spec axes), plus a check of geographic
  correctness and usability in the Spec axis. Fix genuine findings only.
- Don't claim anything passed that wasn't actually run.

## 10. Reports — keep them short

After part 1 and after part 2: what changed, what was tested, what is left, and the exact steps for me to try
it myself. Under 300 words each.

**Success is not the number of files or tests. It is whether a judge understands QuakeShield's value in five
minutes: someone asks for help, the coordinator sees it, the AI says what to do next, a team goes.**
