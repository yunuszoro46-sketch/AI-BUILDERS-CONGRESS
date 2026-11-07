# Rokkha X1 — First impression: landing, guided demo, one visual system (spec, 7 Nov 2026)

Goal: a judge who opens the link understands Rokkha in 10 seconds, sees it working in 60 seconds, and can explore
the full story alone in 5 minutes. Every screen looks like one product.

Build after S9a-1, K1 and K2 exist (the guided demo needs them); target 16 Nov, before the final run on 17 Nov.

## 0. Design references (ideas only)

Take **patterns**, never assets, branding, colours, logos or text, from One Concern and 7Analytics (same rule as the
earlier Sismik reference in CLAUDE.md):

- **Scenario selector** and **side-by-side compare** (baseline vs "What if?") — One Concern style.
- **Forecast time slider** (now → +24 h → +48 h → +72 h) driving the map — 7Analytics style.
- **Ranked list of exposed places** next to the map (cells, hospitals, roads), each with level and reasons.
- **Impact summary strip**: counts of mapped things at risk ("12 cells High · 2 hospitals · 3.4 km of lanes"),
  never estimates of people or money (invariant 12).
- Calm, dense, dark map UI; one accent colour; red/orange/yellow only for risk and priority.

Use the `frontend-ui-engineering` skill and the existing `design-system/quakeshield` tokens (rename the folder to
`rokkha` only if trivial).

## 1. Landing page `/` (replaces the redirect to `/report`)

- **Hero:** the real Old Dhaka map (static or slowly animated) with risk cells glowing, the name **Rokkha · রক্ষা**,
  and one line: "From forecast to found: predict floods, warn people, and coordinate the rescue."
- **Four steps** in a row: Know the risk · Predict · Warn · Respond and find, each with one sentence.
- **Three buttons:** "Start the guided demo" (primary), "Coordinator view", "Citizen app".
- **Honesty strip:** "Prototype. Demo data is synthetic or replayed and labelled. Forecasts: GFS + GloFAS via
  Open-Meteo. Map: © OpenStreetMap."
- Bangla / English toggle. Loads fast: no heavy images; works at 390 px.

## 2. Guided demo `/demo`

A step-by-step tour over the **real** app, not a video:

1. **Know** — `/ops` city risk view; the ranked list of exposed places.
2. **What if?** — K2 scenario: 120 mm rain + high river; compare with baseline.
3. **Predict** — REPLAY forecast with the time slider.
4. **Warn** — the suggested warning; issue it; the citizen phone shows it.
5. **SOS** — the citizen phone sends an SOS; it appears on the map.
6. **Respond** — "Do this next", suggested team, request.
7. **Found** — the team moves (SIMULATED), the citizen signals, "Found: 4".

Layout at 1280+: the coordinator screen large, a **citizen phone frame** and a **field phone frame** beside it.
A side card per step: what you are looking at, why it matters, one "Next" button. "Reset demo" button.

**Sessions:** one browser can't hold three logins. Proposal for owner approval: a `DEMO_MODE=1` server flag (on for
the public demo deployment only) that lets `/demo` act as the seeded demo users inside its frames, labelled
"DEMO ACCOUNTS" everywhere. Off by default; tests prove it is off unless set, and that it never applies outside
`/demo`. Stop and ask if this conflicts with an invariant.

## 3. One visual system across every page

- Same header on `/ops`, `/field`, `/report`, `/quakes`: Rokkha mark, area, role, language toggle.
- One type scale, one spacing scale, one set of status chips (text + colour), one legend style.
- Empty, loading and error states on every page.
- The citizen app (`/report`) is light, large and calm; coordinator views are dark and dense. Same components.

## 4. Checks

- Lighthouse on `/` and `/demo`: performance and accessibility ≥ 90 on the production build.
- 1280 and 390 px, keyboard, visible focus, screen-reader labels, no sideways scroll.
- A first-time person (a teammate who hasn't seen it) completes the guided demo alone in under 5 minutes. Note
  where they got stuck and fix it.
- `npm run check` green. Short report with screenshots of `/`, each demo step, and 390 px views.

## 5. Non-goals

New features beyond the tour, copied third-party designs, marketing claims, invented statistics.
