# QuakeShield design system (master)

Source of truth for the web UI. Tokens live in `src/app/globals.css` (Tailwind v4 `@theme`); this file explains them.
Page-specific differences are in `pages/` and override this file only where they say so.
Hand-authored in the ui-ux-pro-max Master + Overrides format (its `search.py` was not available in this environment, so no
generated database output is quoted here).

## Public web version (plan v5, approved 3 Nov 2026) — wins over the rest of this file
- Audience is the public. Layout reference: the Sismik earthquake tracker (bottom tab bar, map/list toggle, nearby-places list
  with distances, stacked detail cards). Ideas only: no copied assets, branding or text.
- **Public pages are light by default** and follow the system setting. The coordinator workspace keeps the dark default.
- **Magnitude** uses circle size, the number on the marker and its own purple sequential scale (tokens to add in W2:
  `--qs-mag-1` lightest to `--qs-mag-5` darkest, each 3:1 or better on the map). Red, orange and yellow still mean priority only.
- Assembly areas, hospitals and pharmacies use the blue action colour and an icon, never green.
- Pill shapes are allowed for the map/list toggle and the bottom tab bar, as well as filter chips.
- Still banned: full red panels, green "all clear" states, marketing hero text inside the app.

## Product and tone (coordinator workspace)
AI-assisted earthquake incident triage for rescue coordinators. A serious, calm, high-signal operations tool. The AI
is advisory; a human verifies. Not a marketing site, not a mobile SOS app, not a generic admin dashboard.
Pattern: **map-first command workspace** (large map, a queue beside it, one selected-incident panel).
Style: restrained dark operations UI. No gradients, no glass, no decorative animation, no illustrations.

## Colour (semantic tokens; dark is the default, light follows the system setting)
| Token (CSS var / Tailwind) | Dark | Light | Use |
|---|---|---|---|
| `--qs-canvas` / `bg-canvas` | #0b1118 | #eef2f5 | page background |
| `--qs-surface` / `bg-surface` | #111a24 | #ffffff | panels, cards |
| `--qs-raised` / `bg-raised` | #17232f | #f6f8fa | inputs, hovered rows, nested blocks |
| `--qs-line` / `border-line` | #33465a | #8795a3 | dividers (decorative) |
| `--qs-line-strong` / `border-line-strong` | #5b738b | #5b6b7b | control borders (3:1 or better) |
| `--qs-ink` / `text-ink` | #e8eef4 | #12202c | body text (15:1) |
| `--qs-ink-muted` / `text-ink-muted` | #a3b3c2 | #475565 | secondary text (8:1) |
| `--qs-action` / `bg-action` | #2b7bbd | #175cd3 | the one primary action colour; `text-action-ink` on it |
| `--qs-focus` / `outline-focus` | #8ec8ff | #175cd3 | keyboard focus ring |
| `--qs-p-urgent` | #ff6b6b | #b42318 | priority urgent |
| `--qs-p-high` | #f59f4a | #a84300 | priority high |
| `--qs-p-medium` | #e8c34f | #7a5a00 | priority medium |
| `--qs-p-low` | #6cb6ff | #175cd3 | priority low |
| `--qs-p-unknown` | #9aa8b5 | #475565 | unknown / not assessed |
| `--qs-mag-1` … `--qs-mag-5` / `bg-mag-1` … | #9a86e0 #ad97f0 #c1abff #d6c6ff #ece4ff | #8a6fd1 #7650c4 #6236b0 #4e2194 #3a0f73 | earthquake magnitude bands (below 3, 3-4, 4-5, 5-6, 6+); 3:1 or better against land and sea (checked 3 Nov 2026: dark 4.9:1 up, light 3.05:1 up). Text on a magnitude colour is `--qs-p-ink`, large and bold (the lightest light-mode badge is 3.98:1, so the badge number is 20 px bold) |
| `--qs-map-land` / `--qs-map-sea` / `--qs-map-border` | #1c2733 / #0f1720 / #3a4b5c | #f4f1ea / #d7e3ee / #b9c2cc | world-outline basemap on `/quakes` |
| `--qs-warn-*`, `--qs-danger-*` | see globals.css | | notices and errors (background + ink pairs) |

Rules
- Red, orange and yellow mean priority and nothing else, so urgency stays meaningful. Buttons, links and focus use the blue action colour.
- No green anywhere: low or unknown priority and "no reports" must never read as "fine" (project invariant 8).
- Meaning is never colour alone: every priority has a text label and a letter on the map marker (U H M L ?); hazard state is line style plus a popup text.
- Contrast checked 3 Nov 2026 (WCAG 2.1): body 15:1, muted 8:1, every priority colour 6:1 or better on its surface, action button 4.5:1.
- The basemap is the existing light OpenStreetMap style (local tiles); only the chrome around it is dark.

## Typography
System stack, no web-font download (the gateway may have no internet): `system-ui, "Noto Sans Bengali", "Segoe UI", Roboto, sans-serif`.
Scale: 12 meta, 14 body, 16 inputs and list titles, 18 panel headings, 24 page titles. Line height 1.5 for body.
Numbers (times, coordinates, ids) use tabular figures. Sentence case. No all-caps paragraphs.

## Spacing, radius, shadow, motion
- Spacing: Tailwind's 4 px scale; panel padding 16 (12 on narrow screens); 8 between related rows.
- Radius: `rounded-md` 6 px for controls and cards, `rounded-sm` 4 px for chips and badges. No pill shapes except filter chips.
- Shadow: one token, `--shadow-panel`, for the floating map overlays. Nothing else casts a shadow.
- Motion: `--qs-motion: 120ms`, ease-out, only on colour and transform of controls. `prefers-reduced-motion` sets it to 0 and stops map fly-to animation.
- Touch targets 44 px high on coarse pointers; focus ring 2 px with 2 px offset on every interactive element.

## Components (reuse, do not fork)
- `PriorityBadge`, `AssessmentPanel`, `IncidentDetail` in `src/app/incidents/IncidentDetail.tsx`
- `MapView` in `src/app/map/MapView.tsx` (one map for every screen)
- Strings only through `src/lib/strings.ts`. Banned words stay banned: sent, delivered, help is coming, safe route, real-time.

## Safety wording rules (UI copy)
- An AI result is "AI suggestion", is labelled "Unverified", and always shows "Human verification required".
- Never say an area, route or building is safe. Never say help or rescue is on the way. No automatic dispatch exists.
- A missing assessment says "not assessed", an unavailable one says why. "No reports" is not "clear".

## Anti-patterns
Pure red backgrounds for whole panels; colour as the only signal; auto-playing motion; tiny map beside a big table; modal stacks;
hiding the map behind the list on small screens; marketing hero text; green "all clear" states.
