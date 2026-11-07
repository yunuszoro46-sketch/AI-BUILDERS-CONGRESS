# Plan v10 — Rokkha (রক্ষা): from forecast to found

Owner decision, 7 Nov 2026. Supersedes Plan v9 for everything after S8. S0–S8, S8a and the UI pass stay as built.

## 1. What Rokkha is

A multi-hazard platform for Bangladeshi cities that does four things in one system:

1. **Know the risk** before anything happens: which cells, buildings, roads and hospitals are exposed.
2. **Predict** a flood 72 hours ahead and show where the water will collect.
3. **Warn** the people at risk, through a coordinator, in Bangla.
4. **Respond and find**: the rescue loop that is already built.

Flood is the lead climate hazard (Climate Shield). Earthquake stays as the second hazard.

## 2. What we take from the two closest examples

| | What they do | What Rokkha takes | What Rokkha adds |
| --- | --- | --- | --- |
| **One Concern** | City "digital twins" for emergency managers: highest-risk areas, multi-hazard scenarios, impact on infrastructure | A **city risk view** per 250 m cell (exposure, critical sites, access) and a **"What if?" scenario runner** | Runs on free, open data; built for Bangladesh |
| **7Analytics** | ML that predicts how flood water moves through a community, with alerts up to 72 h ahead | **Forecast-driven flood risk per cell for 24/48/72 h**, a **"where water collects" layer**, and an honest ML susceptibility model | Small and explainable, labelled from local records |

**Neither of them** gets the warning to families or the rescue team to people trapped anyway. That is Rokkha's
difference, and it is already built.

Pitch line: *"One Concern showed cities need to see risk before a disaster. 7Analytics showed ML can predict where
flood water goes. Rokkha brings both to Bangladesh, and adds what they don't do: the warning reaching families and
the rescue reaching the people trapped anyway."*

## 3. What already exists (reuse, don't rebuild)

- Map board on `/ops`, Old Dhaka + Shyamoli areas, area switcher, 250 m grid (`grid.ts`), legend, layers.
- Incidents, people counts, AI suggestions (mock), "Do this next", suggested nearest team, live refresh.
- Missions and simulated teams, `/field`, citizen SOS with offline queue, consent, 999 line.
- Hazard reports (`blocked`, `flood`, `fire`), the street graph and `router.ts` (deferred until now).
- Demo reset, Old Dhaka seed, 1,261 tests.

## 4. The build plan

### Before the preliminary (20 Nov): prototype that tells the whole story

| Ticket | What | Target |
| --- | --- | --- |
| **S8b** | Citizen sees the team coming: distance, estimate, signal, found | 7–9 Nov |
| **R1** | Rename to Rokkha: app title, visible strings (Bangla + English), README, docs. Repo and code names stay | 10 Nov |
| **S9a-1** | Rain (GFS) + river (GloFAS) forecasts via Open-Meteo; flood risk per cell for 24/48/72 h with reasons; report boost; REPLAY of a real past storm. Baseline rule until the model lands (spec: `docs/specs/S9a-flood.md`, part 1) | 10–13 Nov |
| **K1** | **City risk view** (One Concern idea): per cell, exposure from OSM (building count, hospitals, schools, ghats, road length). Labelled counts, **never a population or casualty estimate**. Critical sites shown on the map | 14 Nov |
| **K2** | **"What if?" scenario runner**: the coordinator sets rain (mm) and river level (percentile); the same risk function shows which cells go High, which critical sites and roads are in them. Labelled SCENARIO | 15 Nov |
| **D1** | Deploy: free always-on VM with HTTPS, persistent disk, demo reset; laptop + Cloudflare Tunnel as backup | 15–17 Nov |
| **P1** | Preliminary package: written answers, prototype link, team roles, mentor notes | 18–20 Nov |

### Final build (21 Nov – 20 Dec)

| Ticket | What | Target |
| --- | --- | --- |
| **S9a-2** | Warnings: AI suggests, coordinator issues, citizens see it in Bangla; pre-positioning suggestion (spec part 2) | 21–26 Nov |
| **S9c** | **Flood-aware access**: streets in High/Very high cells (or with flood hazard reports) marked "likely impassable"; the suggested team uses **street distance avoiding them** (`router.ts`); ghats offered as boat access points | 27 Nov – 2 Dec |
| **M1** | Plug in the trained model (`<area>.flood-model.json`) and the **"where water collects" layer** (flow accumulation from the DEM, from the teammate); backtest panel | 3–6 Dec |
| **S9b** | Real language model on synthetic data: Bangla/Banglish reports into structured fields; duplicate merging; mock fallback | 7–12 Dec |
| **S10** | Demo scenario and script: the monsoon night, end to end, with REPLAY; rehearsal mode | 13–17 Dec |
| **S11** | Proof and freeze: full run on the deployed link, independent review, `ponytail-audit`, freeze 20 Dec 18:00 | 18–20 Dec |

Final submission 24 Dec 24:00 BST (video, prompt library, disclosures). Congress Day 26 Dec (3-minute pitch).

### Cut order if late (bottom first)

Opening animation → earthquake vulnerability index → K2 scenario runner polish → S9b duplicate merging → M1 flow layer.
**Never cut:** S8b, S9a-1, D1, P1, S9a-2.

## 5. Teammate tracks (no code, start now)

| Track | Done when | By |
| --- | --- | --- |
| Flood model (Colab brief) | Model JSON + labels with sources + backtest; then flow accumulation per cell | 17 Nov / 3 Dec |
| Business model (two-sided) | **Free** for citizens, Fire Service and agencies (government, NGO, donor funded). **Paid** flood risk maps and reports for insurers, banks, developers and factories, from the same forecasts and model. One page | 15 Nov |
| NRB advisor | One Bangladeshi abroad in disaster management or GIS agrees to advise | 18 Nov |
| Mentor | A CloudCamp mentor session booked; notes kept | this week |
| Second labeller | 30 eval reports labelled by two people | 14 Nov |
| Bangla sign-off | Every citizen string and warning checked by a native writer | 16 Nov |
| Submission text | Problem, solution, user, roles, the comparison with One Concern and 7Analytics | 18 Nov |

## 6. Rules added in this plan (to CLAUDE.md after owner approval)

- **Invariant 11:** every forecast and scenario shows its source and time; "Low risk does not mean no flooding";
  forecasts and models only suggest, a coordinator issues warnings; REPLAY and SCENARIO are always labelled.
- **Invariant 12:** exposure is shown as counts of mapped things (buildings, hospitals, roads), never as an estimate
  of people, casualties or money.
- Earthquakes are never forecast; for earthquakes Rokkha shows vulnerability, not prediction.

## 7. The demo story (for the video and the pitch)

1. **Know:** the coordinator opens Old Dhaka: riverside cells with hospitals and ghats highlighted.
2. **What if:** 120 mm of rain and a high river: six cells turn red; two lanes to Mitford Hospital are in them.
3. **Predict:** tonight's forecast (REPLAY of a real storm) shows the same cells High within 24 h.
4. **Warn:** the AI suggests a warning; the coordinator issues it; a family's phone shows it in Bangla.
5. **Respond:** at 2 a.m. the family is trapped and presses SOS; it appears on the map; the AI ranks it first and
   suggests the nearest team by a street that isn't flooded, or a boat from the ghat.
6. **Found:** the family sees the team coming, signals when it's close, and the team taps "Found: 4".

*Forecast to found, in one platform.*

## 8. Success test for the preliminary

A judge opening the prototype link can, in five minutes: see the city risk view, run a "What if?", see the forecast
risk map with its sources, send an SOS and watch it reach the map, and see a team sent. Warnings and flood-aware
routing follow in December.
