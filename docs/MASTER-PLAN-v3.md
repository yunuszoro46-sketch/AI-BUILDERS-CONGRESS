# QuakeShield Master Plan v8 — active execution plan

> **Master Plan v8 supersedes Master Plan v7 as the active execution plan. Master Plan v7 is retained below as
> historical planning context.** Approved: project owner, 4 Nov 2026 ("S4 Authorization").
> **What** we build: [docs/PRODUCT-DIRECTION-v2.md](PRODUCT-DIRECTION-v2.md). Engineering detail: [docs/SPEC.md](SPEC.md).
> Tickets: top block of [docs/TASKS.md](TASKS.md). Vocabulary: [GLOSSARY.md](../GLOSSARY.md). Decisions: [docs/adr/](adr/).

## 1. Status (verified 4 Nov 2026, commit ad8a3f3)
- **Done:** S0 (plan, spec, ADRs), S1 (accounts, sessions), S2 (incidents, schema 7), S3 (route dispositions,
  cleanup). 1037 tests; typecheck, lint, build and production browser checks green. S1–S3 await the owner's browser
  confirmation.
- **Kept from v7 unchanged:** N1–N6, the architecture (`intake`, `incidents`, `missions`, `access`, `intelligence`,
  `geo`; every write takes an Actor), schema 7, the transition tables, the route dispositions, security and offline
  rules, ADRs 0001–0005, the evidence tags [LAW] / [PRACTICE] / [CHOICE].

## 2. What v2 changes compared with v7
| Topic | v7 | v8 (from Product Direction v2) |
|---|---|---|
| Positioning | Disaster intelligence and rescue coordination, earthquake only | AI-Powered Disaster Intelligence; multi-hazard; earthquake fully, flood and cyclone as examples |
| AI | Per-report assessment and suggestions; real provider after the deadline, gated on counsel | Three capabilities (incident, disaster-level, rescue coordination); automatic basic + coordinator-requested deeper analysis; **real provider for synthetic demo data only**, mock fallback; real citizen data still gated on legal review [LAW: PDPA s.29] |
| Grid | 250 m grid, first to cut | **Required**, legend "No reports does not mean no survivors" |
| Demo | Seed script + scripted proof | Old Dhaka scenario (Plan v9, 7 Nov; was Shyamoli) with replay/reset through the real workflows, simulated labels, live public report |
| Deadline | Thu 19 Nov | **Fri 20 Nov 2026** |
| Mission wording | First status `requested` | Kept (Stage I decision, research: never imply a real agency assigned anyone); screens may say "Team requested" |

## 3. Out of scope before 20 Nov
Automatic team recommendation or dispatch, building-safety prediction, early warning, drones, mesh or local networks,
advanced offline navigation, PWA install, individual survivor records, a custom scenario generator, a chatbot, real
citizen data to an external AI, photos, the Dhaka-wide map, PostgreSQL.

## 4. Milestones (serial; each ends with the owner's browser confirmation)
| # | Ticket | Depends | Planned |
|---|---|---|---|
| S4 | People counts as sourced values, conflicts, coordinator-verified count, AI-suggested vs coordinator priority | S2 | Thu 5 Nov |
| S5 | Individual incident intelligence: `uncertainty` + `summary`, hedge-aware mock, link and priority suggestions with accept/reject, AI import boundary, startup sweep, 30-report eval set | S4; **second labeller** | Fri 6 – Sat 7 |
| S6 | Missions with simulated teams, `/field` | S4 | Sun 8 – Mon 9 |
| S7 | Citizen flow: SOS one-tap, consent, 999 line, offline queue with honest wording | S3 | Tue 10 |
| S8 | Integrated map + rescue operations board (action-first `/ops`), 250 m grid layer | S4–S7 | Wed 11 – Thu 12 |
| S9 | AI v2: coordinator-requested deeper analysis, disaster-level and rescue-coordination intelligence (advisory), real provider for synthetic data with mock fallback, caching, rate limits; flood and cyclone example reports | S5, S8; **API key** | Fri 13 – Sat 14 |
| S10 | Old Dhaka demo scenario (Plan v9; was Shyamoli): replay/reset through real workflows, simulated labels | S6–S9 | see Plan v9 |
| S11 | End-to-end proof, independent review, freeze **Tue 17 Nov 18:00** | all | Mon 16 – Tue 17 |
| — | Stabilization only (no features) | S11 | Wed 18 – Thu 19 |
| — | **Submit** | | **Fri 20 Nov** |

**Cut line if late, in order:**

1. The flood and cyclone examples are trimmed to one each.
2. Disaster-level intelligence falls back to a deterministic summary, with the mock only.
3. The real provider is dropped and the mock stays.
4. The SOS one-tap in S7 is dropped.

**Never cut:** S4, S6's lifecycle, S8's board and grid, S10, S11, the N1–N6 proofs, and the stabilization days.

## 5. External dependencies
- **A second human labeller** for the eval set (needed before S5).
- **A real AI provider API key** in `.env.local` (needed before S9). Without it, S9 ships on the mock.
- **The owner's daily browser confirmation.**
- **Counsel** for the PDPA questions (only blocks real citizen data, which is out of scope anyway).

## 6. Open decisions for the owner (none blocks S4)
- `GET /api/status/:id` still returns `locate_requested_at`, always null. The contract is locked.
  - **Recommendation:** remove it in a post-deadline contract change. It is harmless until then.
- The locked chip texts say "verifier". No current web screen shows them; the S7 citizen status will.
  - **Recommendation:** approve new wording in S7, using "coordinator".
- Unused report columns: `name`, `blood_group`, `age`, `locate_requested_at`.
  - **Recommendation:** drop them after the deadline with a tested migration. No real data exists.
- `router.ts` and the facilities data: no slice ticket uses them.
  - **Recommendation:** DEFER; remove after the deadline unless a "places" feature is approved.
- `simulated.ts` ("SIMULATED" label):
  - **Recommendation:** KEEP. S9 uses it to send only synthetic reports to the real provider, and S10 uses it to label demo data.

---

# QuakeShield Master Plan v7 — Disaster intelligence and rescue coordination (HISTORICAL)

> **Historical (superseded by Master Plan v8 above, 4 Nov 2026).** It overrode plans v6, v5 and v4.
> **Approved:** the project owner, 4 Nov 2026 ("go ahead" after Stage I). The full specification is
> [docs/SPEC.md](SPEC.md); vocabulary in [GLOSSARY.md](../GLOSSARY.md); decisions in [docs/adr/](adr/);
> research in [docs/research/](research/); review in [docs/REVIEW-2026-11-04.md](REVIEW-2026-11-04.md).

## Product
A web platform for an earthquake in Dhaka. Citizens report emergencies (anonymous, works with a queued offline save).
An authorised organisation's coordinators turn reports into incidents, verify them, and request missions from rescue
teams. Field responders report progress. AI is advisory decision support with no authority.
QuakeShield is a tool an authorised organisation operates; in the demo every organisation and team is simulated and
labelled so. It does not claim any agency uses it.

## The submission slice (Thu 19 Nov 2026)
A citizen submits a report → it reaches the coordinator's command view → AI organises it (assessment, uncertainty,
suggestions) → the coordinator links, verifies and sets priority → requests a simulated team → the field responder
reports progress → a complete, attributed record. Tickets S0–S10 in `docs/TASKS.md`; freeze Tue 17 Nov 18:00.

## Non-negotiables
N1 module-level permission checks; N2 reports and history never altered; N3 citizens see only their own report's
status; N4 a queued report is never shown as received; N5 AI holds no authority (enforced by imports); N6 the slice is
separate from the platform. Details and proofs: SPEC §0.

## Not changed
Invariants 1–8 and 10, the report object, chip texts, `state.ts`, and the reliability behaviour already built.
Changed with the owner's approval: invariant 9 (signed-in coordinator instead of PIN), the PIN routes retired,
`/api/hazards` coordinator-only, `/api/status/:id` gains `assessment_status`, `/api/submit` returns only the receipt and
that status, missions start as "requested", schema 7 starts fresh (ADR 0005).

---

# QuakeShield Master Plan v6 — AI incident triage first

> **This section overrides all conflicting content below**, including plan v5 (public web) and plan v4.
> **Approved:** the project owner in chat, 4 Nov 2026 ("Adopt, update docs first"), with the final master build prompt.

## One story
QuakeShield turns messy multilingual earthquake reports into structured, explainable, uncertainty-aware triage that
helps human responders decide what to review first. AI is advisory; a trained human decides.

## Users
Residents, witnesses and victims submit reports at `/report` (no PIN, no login). Rescue coordinators and reviewers work
in `/incidents`. The public earthquake pages (`/quakes`, `/quakes/[id]`, 14-day statistics) stay as supporting context.

## The pipeline (must be visible in the product)
Multilingual report → validation and persistence → automatic AI assessment (after the save) → contract validation →
confidence floor and unsafe-claim screen → evidence, uncertainty, missing information → possible related reports
(never auto-merged) → priority queue → map and incident card → human review.

## Task order (details in `docs/TASKS.md`)
1. **AI-3b** automatic assessment after the save — built 4 Nov, accepted.
2. **AI-4** report experience: progress, saved receipt, pending, complete, unavailable, fallback, human-review line.
3. **AI-5** incident intelligence: contract gains `uncertainty` and `summary` (one contract, prompt `triage-v2`,
   schema 7), hedge-aware deterministic mock, "Why this assessment?" panel, related-report suggestions with reasons,
   human-review controls (T3 passphrase, T4 UI) with AI and human visibly separate.
4. **AI-6** map for triage: priority markers, unverified / human-reviewed labels, map-list sync, no safe-area claim.
5. **AI-8** judge-ready browser proof, including a simulated AI failure.
Only after AI-8: a real provider (Gemini) as an isolated task.

## Scope freeze (not now)
Real Gemini, local model, `/briefing`, automatic dispatch, building-safety prediction, early warning, sensors,
countdowns, SOS PIN, native app, PWA install flow, mesh / LoRa / beacon / SMS claims, profile or medical ID,
new chart or map architecture, new queue architecture, auto-merging, chatbot, marketing landing page.
W4–W8 (emergency screen, places, public shell, "I'm trapped") are parked as roadmap.

## Not changed
Invariants 1–10, the report object, chip texts, `state.ts`, the endpoints and clock rules in section 4 below, and
every reliability behaviour already built (idempotency, receipts, WAL, migrations, throttle, attempt cap, fallback).

---

# QuakeShield Master Plan v5 — Public web version

> **This section overrides all conflicting content below**, including the "Current Scope Override" and Master Plan v4.
> **Approved:** team lead, 3 November 2026. Details: `docs/AMENDMENT-PUBLIC-WEB.md`. Tasks: W1–W7 in `docs/TASKS.md`.

## Product
A public earthquake website for Dhaka. Web only: a native app is not possible now.
It uses the internet when available and falls back to offline for the emergency screen and for saving and queueing reports.
Design reference: the Sismik earthquake tracker, for layout and ideas only (no copied assets, branding or text).

## Audience
The public. The coordinator workspace (`/incidents`, AI triage, review timeline) stays built and reachable, but is no longer the focus.
Only a verifier can confirm or clear a hazard; the public only reports.

## Features (in task order)
1. **W2 Earthquake map + list** — USGS GeoJSON feed via `GET /api/quakes` (EMSC second; other sources roadmap). Source and fetch time always shown; offline shows the last copy and its age.
2. **W3 Earthquake detail + statistics** — magnitude, depth, time, distance from you; counts by magnitude band and by day for 14 days.
3. **W4 Emergency screen** — call 999, "Open SMS with my location", quick status messages saved through the existing queue. Works fully offline.
4. **W5 Assembly areas nearby** — open spaces, hospitals and pharmacies from `public/facilities.json`, by distance, with verified date. Real data blocked by D6.
5. **W6 Public shell** — bottom tabs (Quakes, Places, Report, Emergency); `/` opens `/quakes`.
6. **W7 Browser proof** — production build, network on and off.

## Rules added or changed
- Invariant 3 now covers the emergency screen and saving a report; live earthquake data may need the internet.
- New invariant 10: earthquake data always shows its source and when it was fetched; no connection never means "no earthquakes".
- Wording: "latest" / "updated HH:MM", never "real-time"; "I'm OK" / "আমি ঠিক আছি", never "safe".
- Colour: magnitude uses circle size, the number and its own purple scale; red, orange and yellow stay priority only; no green. Public pages are light by default.
- No new dependency: built-in `fetch` for feeds, plain SVG for charts.

## Not changed
Report object, chip texts, the five gateway states, `state.ts`, endpoints and clock rules in section 4 below.

---

# QuakeShield — Current Scope Override

> **This section overrides all conflicting content below.**
>
> **Updated:** 3 November 2026

## Current product

QuakeShield is a web-only earthquake incident-triage demonstration.

Its purpose is to help rescue coordinators understand and prioritise messy citizen reports by using AI to extract evidence, uncertainty, missing information, and possible related incidents.

The current users are:

- victims and witnesses, who submit reports;
- rescue coordinators, who review and prioritise reports;
- field responders, who perform human verification.

The AI is advisory only. Human responders remain responsible for verification and decisions.

---

## Do not discard this completed work

The following existing work is valuable and must be preserved unless a direct conflict is proven.

### Backend reliability

Keep:

- SQLite database access;
- WAL and concurrency protections;
- database schema validation;
- request IDs;
- `/api/health`;
- `/api/ready`;
- API error contracts;
- request validation;
- idempotency;
- two-process concurrency tests;
- CI checks;
- linting;
- type checking;
- production build checks;
- logging and failure handling;
- strict `400`, `401`, `404`, `409`, `422`, `500`, and `503` behavior where already implemented.

### Existing report and hazard foundations

Keep and build on:

- report persistence;
- report IDs;
- report status tracking;
- report delivery status;
- hazard persistence;
- hazard status handling;
- human-confirmed hazard states;
- report event history;
- gateway synchronization behavior;
- existing request and response wire formats unless an additive change is required;
- graph-backed `edge_id` validation;
- canonical `min-max-key` edge format;
- `public/graph.json`;
- deterministic graph routing;
- route tests;
- map data and existing map rendering;
- existing demo seed/reset tooling where useful.

### Existing quality work

Keep:

- `docs/HANDOFF.md`;
- `docs/TASKS.md`;
- `CLAUDE.md`;
- existing architecture decisions;
- existing tests;
- existing test fixtures;
- existing CI configuration;
- existing documentation of API contracts;
- the deleted `src/lib/offline-queue.ts` decision;
- the canonical queue decision where still needed by existing backend behavior.

Do not rewrite stable backend behavior only to make it look newer.

---

## What changes

The existing backend becomes the deterministic foundation around a new AI assessment layer.

The flow is:

```text
victim or witness submits report
        ↓
existing validation and persistence
        ↓
AI assessment is requested once
        ↓
assessment is validated and stored separately
        ↓
responder dashboard displays the assessment
        ↓
map, routing, status, and delivery continue to use deterministic code
```

AI must not replace the existing report, hazard, routing, database, or state-machine contracts.

AI adds interpretation. It does not become the source of truth.

---

## Keep, adapt, or remove

### Keep unchanged

Keep these unless tests prove they are unused:

- server-side API foundation;
- database and concurrency layer;
- request validation;
- report persistence;
- hazard persistence;
- report and hazard state transitions;
- map graph;
- route calculation;
- health and readiness endpoints;
- request IDs;
- CI;
- tests;
- build scripts;
- logging;
- error handling;
- seed data infrastructure.

### Adapt

Adapt these to support the new web AI flow:

- report submission UI;
- report dashboard;
- map display;
- report status display;
- demo data;
- report API response types;
- documentation;
- task list;
- handoff documentation.

Additive changes are preferred. Do not break existing API consumers without a documented migration.

Add:

- optional image metadata or image storage reference;
- AI assessment status;
- AI assessment result;
- model/provider metadata;
- evidence;
- confidence;
- missing information;
- possible related report IDs;
- human-review requirement.

### Remove completely

Remove mobile-only or unused functionality when repository search proves that it is not required by the current web demo:

- native mobile-app claims;
- PWA installation claims;
- phone-device simulation;
- real-device offline claims;
- SOS PIN acknowledgement UI;
- verifier PIN UI;
- location-beacon UI;
- phone-to-phone radio or mesh UI;
- LoRa UI;
- SMS UI;
- victim phone profile or Medical ID UI;
- phone-specific airplane-mode demos;
- phone reconnect animations;
- device-specific rescue flows;
- automatic location-beacon requests;
- AI chat pretending to be emergency services;
- automatic rescue dispatch;
- automatic safe-zone declarations;
- automatic report merging;
- unused duplicate queue implementations;
- unused future-roadmap code that is not called by the web demo.

Do not delete a module only because its filename sounds mobile-specific. First search all imports, tests, route references, scripts, and documentation references.

Delete only after:

```text
repository search shows no required references
→ tests are updated
→ documentation is updated
→ build passes
→ no active web flow depends on it
```

If existing backend code is retained only for future capability, move it out of the active plan and label it:

```text
Future capability — not part of the current web demo
```

---

## SOS PIN decision

The SOS PIN acknowledgement workflow is out of current scope.

Do not:

- modify it;
- repair it;
- add new UI for it;
- include it in the demo;
- include it in acceptance criteria;
- describe it as a current feature.

Existing PIN-related backend code may remain temporarily if removing it would risk the stable API or database contracts. If it is unused by the web demo and safe to remove without breaking retained contracts, remove it in a separate cleanup change.

The current product is not blocked by PIN functionality.

---

## Offline and queue decision

The current product is a web demonstration, not a mobile offline product.

Do not claim:

- reliable device offline operation;
- background mobile sync;
- service-worker emergency delivery;
- phone restart survival;
- radio or mesh delivery;
- rescue communication without network access.

Keep an existing queue only if it is required for the current browser report-submission flow or existing tested backend behavior.

If the queue is only a phone-specific implementation and has no active web dependency:

1. remove its imports and tests;
2. remove its mobile documentation;
3. remove it;
4. keep the canonical server persistence path;
5. use deterministic demo mode when the AI provider is unavailable.

Never maintain two queue implementations.

---

## AI addition

Add an isolated server-side AI assessment module.

The AI assessment must contain:

```ts
type IncidentAssessment = {
  incident_type:
    | "building_damage"
    | "road_blockage"
    | "fire"
    | "injury"
    | "possible_trapped_people"
    | "utility_damage"
    | "other"
    | "unclassified";

  priority:
    | "urgent"
    | "high"
    | "medium"
    | "low"
    | "unknown";

  confidence: number;
  evidence: string[];
  missing_information: string[];
  possible_related_report_ids: string[];
  recommended_human_action: string;
  requires_human_review: true;
};
```

The assessment must be stored separately from the authoritative report and hazard state.

The AI may:

- interpret messy text;
- understand Bangla, English, and mixed language;
- interpret optional images;
- identify visible evidence;
- identify possible incident type;
- identify uncertainty;
- identify missing information;
- suggest possible related reports;
- recommend human review.

The AI may not:

- confirm hazards;
- clear hazards;
- declare buildings safe;
- declare buildings unsafe;
- dispatch rescue;
- diagnose injury;
- change report state;
- calculate routes;
- calculate distances;
- replace human verification.

---

## Current acceptance target

The first complete vertical slice is:

```text
submit report
→ persist report using existing backend
→ assess once with AI or deterministic mock
→ validate assessment
→ persist assessment
→ display evidence and uncertainty
→ display missing information
→ display human-review requirement
→ show report on existing map
→ show existing deterministic status and route behavior
```

The demo must prove that the old reliable backend is still working while the new AI layer adds useful interpretation.

---

## Migration order

Work in this order:

### Step 1 — Repository inventory

Search before changing:

```bash
git status
git log --oneline -10
rg -n "SOS|PIN|offline|service.?worker|device|beacon|LoRa|mesh|SMS|Medical ID|airplane|PWA|mobile" .
rg -n "report|hazard|route|graph|queue|sync|health|ready|concurrency" src app docs scripts
```

Create a table:

| Area | Decision |
|---|---|
| Backend foundation | Keep |
| Report persistence | Keep |
| Hazard and map foundation | Keep |
| Deterministic routing | Keep |
| AI assessment | Add |
| Victim report form | Adapt |
| Responder dashboard | Adapt |
| Mobile-only code | Remove if unused |
| SOS PIN workflow | Exclude; remove if safely unused |
| Phone offline simulation | Remove from active product |
| Duplicate unused queue | Remove |
| Future integrations | Move to future scope |

### Step 2 — Protect existing contracts

Run the current tests before changing anything.

Do not change stable contracts unless the new report-assessment feature requires an additive extension.

### Step 3 — Remove obsolete active references

Update:

- `README.md`;
- `CLAUDE.md`;
- `docs/HANDOFF.md`;
- `docs/TASKS.md`;
- this plan;
- active UI copy;
- demo scripts.

Remove current claims about:

- mobile apps;
- real-device offline support;
- SOS PIN acknowledgement;
- verifier actions;
- beacons;
- phone mesh;
- rescue dispatch.

### Step 4 — Add the AI layer

Implement:

- provider interface;
- deterministic mock provider;
- schema validation;
- safe fallback;
- assessment persistence;
- provider timeout;
- bounded retries;
- token-aware caching.

### Step 5 — Connect existing UI

Reuse the existing:

- report flow;
- dashboard;
- map;
- status display;
- route display.

Add AI assessment panels rather than rebuilding the application.

### Step 6 — Delete unused code

After the new web flow passes, delete only code that:

- has no active imports;
- has no required tests;
- has no active route dependency;
- is not needed for retained API compatibility;
- belongs exclusively to removed mobile/PIN/device behavior.

### Step 7 — Verify

Run:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Also run the existing concurrency, API, graph, route, and browser tests.

---

## Definition of success

The work is successful when:

- existing backend reliability remains intact;
- existing report persistence remains intact;
- existing hazard and routing behavior remains intact;
- old unused mobile/PIN/device functionality is no longer part of the active product;
- no duplicate queue or abandoned implementation remains active;
- victims can submit reports through the web;
- rescue coordinators can review AI-assisted assessments;
- AI evidence and uncertainty are visible;
- human review remains authoritative;
- provider failure does not lose the report;
- the demo does not make unsafe claims;
- token and provider costs are controlled;
- the final repository has one clear product direction.

---

#  some updates in the plan
# QuakeShield Master Plan v4

> **Status:** Authoritative project plan  
> **Last updated:** 3 November 2026  
> **Project:** QuakeShield  
> **Format:** Web-only demonstration  
> **Primary purpose:** AI-assisted earthquake incident triage  
> **Primary user:** Rescue and disaster-response coordinators  
> **Secondary user:** Field responders and human reviewers  
> **Data contributors:** Victims, witnesses, and local residents  

---

## 1. Authoritative Rule

This file is the source of truth for the current QuakeShield project direction.

If this document conflicts with older plans, reports, task lists, comments, or existing unfinished code, this document wins.

Existing backend code related to mobile behavior, PIN acknowledgement, device synchronization, or future capabilities may remain in the repository, but it must not be presented as part of the current active demo unless this document explicitly includes it.

The current demo is:

- web-only;
- AI-first;
- earthquake-focused;
- designed for a rescue-team review workflow;
- supported by victim and witness report submission;
- advisory rather than authoritative;
- safety-conscious and uncertainty-aware.

---

## 2. The Core Problem

After an earthquake, rescue teams receive many scattered reports:

- incomplete descriptions;
- emotional or colloquial language;
- Bangla, English, and mixed-language reports;
- reports without exact locations;
- reports with optional photographs;
- repeated reports describing the same incident;
- uncertain claims about trapped people, damage, fire, injuries, or blocked roads.

The rescue team cannot quickly determine:

1. which reports deserve attention first;
2. which reports may describe the same incident;
3. what evidence supports each report;
4. what information is still missing;
5. which claims are uncertain and require human verification.

QuakeShield solves this one problem:

> **QuakeShield transforms messy earthquake reports into explainable, uncertainty-aware incident assessments that help human responders prioritise verification.**

QuakeShield does not replace rescue teams, trained assessors, emergency services, or structural engineers.

---

## 3. Users and Responsibilities

### 3.1 Primary user: Rescue coordinator

The rescue coordinator uses QuakeShield to:

- review incoming reports;
- identify urgent reports;
- compare related reports;
- inspect evidence and uncertainty;
- see missing information;
- review map locations;
- assign human verification;
- prepare a situation briefing.

### 3.2 Secondary user: Field responder

The field responder uses QuakeShield to:

- inspect a prioritised incident;
- review the original report;
- see supporting evidence;
- see possible related reports;
- record human-review status;
- add verified observations.

### 3.3 Data contributor: Victim or witness

A victim or witness uses QuakeShield to:

- submit a report;
- describe what they see;
- attach an optional image;
- provide a location;
- report possible damage, injury, fire, blockage, or trapped people;
- see that their report was received and is under review.

Victims are not required to understand AI confidence scores or technical assessment details.

### 3.4 Two user views

The same report may have two views.

#### Contributor view

Use simple, calm language:

- “Report received.”
- “This report is being reviewed.”
- “This location is not confirmed safe.”
- “Avoid entering visibly damaged buildings.”
- “Do not rely on an AI assessment as a safety certification.”

#### Responder view

Show detailed information:

- incident category;
- priority;
- confidence;
- evidence;
- missing information;
- possible related reports;
- AI limitations;
- human-review state;
- source report;
- timestamps;
- model and assessment status.

---

## 4. Current Scope

### 4.1 Included in the active demo

The active web demonstration must show:

1. A user submits an earthquake report.
2. The report is saved.
3. The report appears in the responder dashboard.
4. The report may contain Bangla, English, or mixed-language text.
5. The report may include an optional image.
6. AI produces a structured advisory assessment.
7. The assessment includes evidence and uncertainty.
8. Missing information is shown.
9. Possible related reports are suggested.
10. Reports appear on a map.
11. Report and delivery statuses are visible.
12. A deterministic route can be calculated around confirmed hazards.
13. A source-linked incident briefing can be displayed.
14. The system falls back safely when AI is unavailable.
15. Demo data can be seeded and reset.
16. The complete flow works in a browser.

### 4.2 Explicitly excluded from the active demo

Do not build or present these as current features:

- mobile application;
- PWA installation;
- real-device offline guarantees;
- real-world emergency dispatch;
- SOS PIN acknowledgement workflow;
- verifier PIN authentication;
- location beacons;
- LoRa or phone mesh;
- SMS delivery;
- drone imagery;
- automatic safe-zone declaration;
- AI-based rescue dispatch;
- medical diagnosis;
- structural safety certification;
- automatic report merging;
- automatic hazard confirmation;
- unreliable AI triage presented as fact;
- victim chat with an AI pretending to be emergency services.

Old code for excluded features may remain untouched as future capability. It must not appear in current acceptance criteria, UI claims, README claims, demo narration, or judging materials.

---

## 5. AI Is the Primary Feature

AI must solve the difficult part of the product.

### 5.1 AI responsibilities

AI may:

- interpret free-form report text;
- understand Bangla, English, and mixed-language text;
- extract incident facts;
- identify possible incident types;
- identify urgency signals;
- interpret visible image evidence;
- identify possible trapped-person mentions;
- identify possible injuries, fire, smoke, blockage, or structural damage;
- identify uncertainty;
- identify missing information;
- suggest possible related reports;
- generate a concise source-linked briefing;
- recommend a human-review action.

### 5.2 Deterministic software responsibilities

Ordinary code must handle:

- database persistence;
- input validation;
- report IDs;
- image size limits;
- state transitions;
- authentication and permissions;
- map rendering;
- graph routing;
- distance calculations;
- hazard penalties;
- confirmed-hazard filtering;
- API retries;
- idempotency;
- status history;
- audit records;
- caching;
- provider timeouts;
- rate limiting;
- error handling.

### 5.3 Human responsibilities

Humans must:

- verify incidents;
- confirm or reject hazard reports;
- decide operational priority;
- decide whether a location may be approached;
- decide whether rescue action is required;
- make medical and structural judgments;
- authorise consequential actions.

---

## 6. Safety Rules

QuakeShield is a disaster-related system. A misleading result may put people at risk.

The AI must never:

- declare a building safe;
- certify a building unsafe;
- diagnose an injury;
- promise that rescue is coming;
- dispatch emergency services;
- invent a hospital, shelter, road, or facility;
- direct people to an AI-estimated safe location;
- claim that people are trapped as a confirmed fact;
- silently merge or delete reports;
- change an authoritative report state;
- hide uncertainty;
- use confidence as proof of correctness.

Use cautious language:

- “Possible building damage”
- “Possible trapped people — unconfirmed”
- “Reported road blockage”
- “Visible evidence may indicate damage”
- “Evidence is incomplete”
- “Human review required”
- “Unverified report”
- “Do not treat this location as confirmed safe”
- “AI-assisted assessment”

Never use:

- “This building is safe.”
- “This building is unsafe.”
- “Rescue is on the way.”
- “The AI confirms people are trapped.”
- “This is a safe route.”
- “The location has been cleared” unless an authorised human has cleared the specific hazard.

---

## 7. AI Incident Assessment Contract

Use a strict server-side schema.

```ts
type IncidentAssessment = {
  incident_type:
    | "building_damage"
    | "road_blockage"
    | "fire"
    | "injury"
    | "possible_trapped_people"
    | "utility_damage"
    | "other"
    | "unclassified";

  priority:
    | "urgent"
    | "high"
    | "medium"
    | "low"
    | "unknown";

  confidence: number;

  evidence: string[];

  missing_information: string[];

  possible_related_report_ids: string[];

  recommended_human_action: string;

  requires_human_review: true;
};























# QuakeShield — Current Scope Override

> **This section overrides all conflicting content below.**
>
> **Updated:** 3 November 2026

## Current product

QuakeShield is a web-only earthquake incident-triage demonstration.

Its purpose is to help rescue coordinators understand and prioritise messy citizen reports by using AI to extract evidence, uncertainty, missing information, and possible related incidents.

The current users are:

- victims and witnesses, who submit reports;
- rescue coordinators, who review and prioritise reports;
- field responders, who perform human verification.

The AI is advisory only. Human responders remain responsible for verification and decisions.

---

## Do not discard this completed work

The following existing work is valuable and must be preserved unless a direct conflict is proven.

### Backend reliability

Keep:

- SQLite database access;
- WAL and concurrency protections;
- database schema validation;
- request IDs;
- `/api/health`;
- `/api/ready`;
- API error contracts;
- request validation;
- idempotency;
- two-process concurrency tests;
- CI checks;
- linting;
- type checking;
- production build checks;
- logging and failure handling;
- strict `400`, `401`, `404`, `409`, `422`, `500`, and `503` behavior where already implemented.

### Existing report and hazard foundations

Keep and build on:

- report persistence;
- report IDs;
- report status tracking;
- report delivery status;
- hazard persistence;
- hazard status handling;
- human-confirmed hazard states;
- report event history;
- gateway synchronization behavior;
- existing request and response wire formats unless an additive change is required;
- graph-backed `edge_id` validation;
- canonical `min-max-key` edge format;
- `public/graph.json`;
- deterministic graph routing;
- route tests;
- map data and existing map rendering;
- existing demo seed/reset tooling where useful.

### Existing quality work

Keep:

- `docs/HANDOFF.md`;
- `docs/TASKS.md`;
- `CLAUDE.md`;
- existing architecture decisions;
- existing tests;
- existing test fixtures;
- existing CI configuration;
- existing documentation of API contracts;
- the deleted `src/lib/offline-queue.ts` decision;
- the canonical queue decision where still needed by existing backend behavior.

Do not rewrite stable backend behavior only to make it look newer.

---

## What changes

The existing backend becomes the deterministic foundation around a new AI assessment layer.

The flow is:

```text
victim or witness submits report
        ↓
existing validation and persistence
        ↓
AI assessment is requested once
        ↓
assessment is validated and stored separately
        ↓
responder dashboard displays the assessment
        ↓
map, routing, status, and delivery continue to use deterministic code
































# QuakeShield Master Plan v3

> Section 10 (16 Nov – 26 Dec) added 30 Oct. Claude Code: sections 3, 4 and 6 are the ones you need.

One plan, merged from the Master Plan v2 brief, the Pre-Build Plan (28 Oct) and the feasibility review response. This replaces all three.
30 October 2026 · ClimateSphere AI, Climate Shield challenge · Preliminary deadline Sun 15 Nov 12:00 · Final Sat 26 Dec, DIU Ashulia
**Rule of this document.** If a feature isn't in section 3, it isn't built before 15 Nov. If a date isn't in section 2, it isn't a deadline. Where the three source documents disagreed, section 1 says which won and why. Change this document first, then the code.
## 1. What the three documents disagreed on, and the decision

| Topic                     | Brief v2 said                                    | Pre-Build Plan said                                 | Decision and reason                                                                                                                                                                                                                                            |
|---------------------------|--------------------------------------------------|-----------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Feature freeze            | 12 Nov                                           | 8 Nov                                               | **8 Nov.** Freezing on the 12th leaves no room to run 13 tests, write 150 sentences and shoot a video. Four days of testing is the minimum.                                                                                                                    |
| Submission                | 15 Nov                                           | Target 12 Nov, hard stop 13 Nov                     | **Submit Thu 13 Nov.** The 15 Nov 12:00 deadline is the portal's, not ours. Two days of slack is the insurance.                                                                                                                                                |
| Working model             | not stated                                       | implied by 12 Nov tests done                        | **Mon 10 Nov:** T1–T13 passed and logged. This is the date the team agreed on 27 Oct and it sits correctly between freeze and video.                                                                                                                           |
| SOS phone states          | "merged from five to three"                      | Four: saved → gateway → acknowledged → confirmed    | **Four.** `confirmed` applies to hazard reports, `acknowledged` to SOS; a survivor can submit both kinds, so the phone needs both. "Three" in the brief counted only SOS.                                                                                      |
| Hazard types              | blocked, flood                                   | blocked, flood; fire is Tier 3                      | **Blocked and flood in Tier 1.** Flood is what proves "same engine for floods" to Climate Shield judges. Fire stays Tier 3.                                                                                                                                    |
| Wrongly confirmed closure | Open gap: "no Clear button, decide before FINAL" | 'cleared' in schema, no button                      | **Add Clear now.** It is the same `/api/verify` endpoint with one more allowed transition and one more button. About 20 lines. A judge will ask "what if the verifier is wrong?" and "we can't undo it" is the worst answer in the room.                       |
| Clock handling            | Open gap                                         | Gateway sets `received_at`, phone sets `created_at` | **Keep that, plus one rule:** the dashboard shows `received_at` for delivery and `created_at` for "when it happened", and flags a row if `created_at` is more than 5 min ahead of `received_at` ("phone clock ahead"). Ordering always uses the gateway clock. |
| Numeric targets           | Open gap: tests lack thresholds                  | Some stated (3 s map, 10 s SOS, 30 s sync)          | **Every test now has a number** (section 6). Targets are pass/fail thresholds; the results table reports the measured value beside each.                                                                                                                       |
| "How it's done today"     | Open gap: no sourced section                     | not covered                                         | **Written in section 8**, with the sources to verify before submission.                                                                                                                                                                                        |
| Team and owners           | Open gap: "please fill in"                       | roles by function                                   | **Four roles with blanks in section 7.** Fill in names today; an item with no owner is cut.                                                                                                                                                                    |
| Dashboard auth            | Shared PIN                                       | Shared PIN, real auth in final                      | **Shared PIN.** Agreed. Stated on the limitations slide.                                                                                                                                                                                                       |
| Secure context            | Chrome flag or local cert                        | Chrome flag on team phones; HTTPS in final          | **Chrome flag for the preliminary.** Decided by spike S1. The `/demo` laptop page covers judges who can't set a flag.                                                                                                                                          |

## 1a. Amendment of 3 Nov 2026 (team lead, in chat)

*Where this section disagrees with sections 2, 3 or 7, this section wins. Sections 2 and 7 are rewritten once the dates below are confirmed.*

**Decisions.**
- The tiers (T1/T2/T3) and the 6 Nov stretch gate are dropped. Items 12-16 and the items below are all built, in the order in `TASKS.md`. The offline core (items 1-4, 6, 9) still comes first and still must pass before the rest.
- The deadline is extended to **20 Nov**.
- **Exits.** Exit and assembly points go in `data/facilities.json` (type `exit`). Route offers the three nearest destinations, avoiding confirmed hazards. No new routing code. The fixed line stays "Suggested route based on reports up to HH:MM. No route is guaranteed safe." No UI text says "safe route".
- **Victim info.** An SOS carries `name`, `blood_group`, `age` and the location fix. Everything else (gender, conditions and allergies, relatives' phones, likely hiding places, photo, social links) is stored only on the phone and shown on a Medical ID screen to someone who has the phone in hand. It is never sent to the gateway.
- **Locate.** A verifier can request a "locate" on an SOS. The phone sees the flag on its next sync and, only while the app is open, plays a tone and shows a banner. A closed, locked or dead phone cannot be alerted; this is said on the limitations slide.
- **AI** is a primary feature, advisory only. Every output is labelled "AI suggestion". It never sets `confirmed` or `cleared`. It never sits on the SOS path.
- **Demo data.** Simulated reports are seeded through the real API and always labelled SIMULATED.

**New items.**

| # | Feature | Exact behaviour | Done when |
|---|---|---|---|
| 17 | Exits as destinations | `data/facilities.json` holds hospitals, open spaces and exits, each with `type`, lat, lon, source and verified date. Route uses the three nearest of any type. | Exit shows in the route list with its verified date |
| 18 | Medical ID | Phone-only profile: name, blood group, age, gender, conditions and allergies, relatives' phones, likely hiding places, optional photo, social links. Opens offline from the home screen. Screen says the card is readable by anyone holding the phone. | Opens in airplane mode; nothing but name, blood group, age leaves the phone |
| 19 | Profile in SOS | Optional `name`, `blood_group`, `age` copied from Medical ID into the SOS report. Dashboard shows them. | SOS with these fields stored and returned by `/api/reports`; `device_id` still not returned |
| 20 | Locate beacon | `POST /api/alert/:id` (PIN) sets `locate_requested_at`. `GET /api/status/:id` returns it. Phone plays a tone and shows "A responder asked this phone to make a sound." while the app is open. | Tone within one sync (5 s) with the app open; wrong PIN gives 401 |
| 21 | AI triage and brief | On the gateway, after the receipt: priority score with reasons, ranked dashboard list, bn and en situation brief linked to source rows, duplicate-SOS grouping, density of real reports by area. Labelled "AI suggestion". | Key removed: dashboard still works and shows "unclassified" |
| 22 | Local model fallback | Small model on the gateway, used when there is no internet or key. Confidence shown. Keyword fallback if it fails. | Gateway with internet cut: a Bangla note still gets a label |
| 23 | Demo data | `scripts/seed-demo.mjs` posts simulated SOS and hazard reports through the real API. Dashboard marks them SIMULATED. | Seeded run shown on the dashboard with every row labelled |

**Contract changes (approved in chat, 3 Nov 2026).**
- Report object: optional, SOS only, `name` (at most 60 code points), `blood_group` (`A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-` or `unknown`), `age` (integer 0 to 120). The 16 KB cap stays. A hazard must not carry them. `/api/reports` returns them; it still never returns `device_id`.
- Schema version becomes 3. The refuse-an-old-file rule stays; there is still no migration.
- New endpoint `POST /api/alert/:id` (PIN header, same constant-time check). It writes `locate_requested_at` and an event row in one transaction, and a repeat changes nothing. It is not a state. **`src/lib/state.ts` is not edited.**
- IndexedDB gets a `profile` store for Medical ID. Only the three fields above are ever copied into a POST.

**Proposed dates (not final until the team lead confirms).**

| Date | Work |
|---|---|
| Mon 3 - Wed 5 Nov | Gate 1: T04 to T07 (offline core) |
| Thu 6 - Sat 8 Nov | T08 to T11: hazard report, graph, routing with exits, dashboard |
| Sun 9 - Tue 11 Nov | Items 18 to 20: Medical ID, profile in SOS, locate beacon |
| Wed 12 - Fri 14 Nov | Items 21 to 23: AI, local model, demo data; T12 strings and help |
| Sat 15 Nov | Feature freeze |
| Sun 16 - Mon 17 Nov | Tests T1 to T14 on real phones, E1 scored |
| Tue 18 - Wed 19 Nov | Video, summary, README |
| Thu 20 Nov | Submit |

## 1b. Pivot of 3 Nov 2026: a laptop simulation of the phone app (team lead, in chat)

*Wins over sections 1a, 2, 3 and 7 where they disagree. It does not change section 4 contracts or the invariants.*

**Decision.** The project is shown as an **interactive simulation on a laptop**, not on real phones. `/demo` shows two or three phone-shaped frames (iframes of the real survivor routes) beside the real `/dashboard`, driven by a scenario with Play / Pause / Step. It runs on the real gateway API, database and state machine. It is used live and screen-recorded for the video.

**Choices.**
- Map: a real OpenStreetMap ward in Dhaka, tiles served locally from `public/map`, graph from osmnx. The ward is chosen at the desk and its bounding box recorded in `data/ward.json`.
- AI: live (Groq) when a key and internet exist, otherwise recorded example outputs. Each result says which: "AI suggestion (live)" or "AI suggestion (recorded example)".
- Per-phone isolation: `?phone=A|B|C` namespaces the IndexedDB name and the `device_id` (same-origin iframes share storage).
- Simulated radio: one `gatewayFetch()` seam used by `sync()`. Only with `?demo=1` does it consult a switch set by the `/demo` page. Offline rejects like a real network failure, so "a failure changes nothing" covers the demo path. Without `demo`, behaviour is unchanged.
- Demo rows are marked by `app_version` starting with `demo`. No contract change. "Reset demo" deletes only those rows.

**Honesty rules for the demo.**
- A permanent "SIMULATION" ribbon on every demo screen.
- "Airplane mode" and "gateway down" are simulated switches. Say "same logic, simulated radio". Never say it works offline on a phone.
- Demo hazards are fictional but sit on real roads and are labelled SIMULATED. Facilities and exits keep a source and verified date; say they were verified from OpenStreetMap at the desk.
- Invariants 1 to 9 apply to the demo unchanged. In particular no text says sent, delivered, help is coming, safe route or real-time.

**No longer work items (roadmap slide, future tense).** Spikes S1 to S3, the Chrome flag, the hotspot choice, PCAPdroid, and every "confirm on a real phone" Done-when. A native phone app, service-worker offline pack on real devices, and the local model on the gateway (item 22) are roadmap.

**New items.** 24: `/demo` shell (frames, control bar, simulated radio switches, per-phone isolation). 25: scenario engine (typed steps, reset, captions, recorded AI fixtures, `scripts/seed-demo.mjs`).

**Story, about 3 minutes.** (1) Ward map, four exits, three blocked or damaged (simulated), one open. (2) Phone A online: a Bangla note is classified and ranked. (3) Network cut: Phone B one-tap SOS, amber chip. (4) Reconnect: chip turns blue with gateway time; dashboard shows name, blood group, age, location. (5) Verifier confirms a blocked road; Phone A's suggested route updates. (6) Rescuer taps Locate; Phone B plays a tone while open. (7) Medical ID opened on the found phone. (8) AI triage list and bn/en brief, labelled. (9) Gateway killed: new SOS stays amber; gateway back: blue.

**Dates.** Still proposed, not final: see 1a. The team lead has not confirmed a freeze date.

## 2. Fixed facts and gates

| Gate              | Date             | Evidence that passes it                                                                                                                                        |
|-------------------|------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Spike done        | Fri 31 Oct       | S1–S4 pass on at least two phones; gateway device chosen; ward walked and bounding box fixed. If the 29 Oct spike already ran, record its results and move on. |
| Offline core      | Sun 2 Nov        | Airplane-mode SOS saved, survives reboot, turns blue on joining the gateway. **Nothing else starts until this passes.**                                        |
| Stretch decision  | Thu 6 Nov        | If every Tier 1 item is green, Tier 3 may begin. Otherwise Tier 3 is cut without discussion.                                                                   |
| Feature freeze    | Sat 8 Nov        | No new code after this date. Bug fixes only, each tied to a failing test.                                                                                      |
| Working model     | Mon 10 Nov       | T1–T13 run on real phones, logged with screenshots; 150-sentence evaluation scored; raw screen recording of the full loop kept as backup.                      |
| Video and summary | Wed 12 Nov       | Final video exported; one-page summary filled with measured numbers; README complete.                                                                          |
| Submit            | Thu 13 Nov       | Submitted on the portal. Hard stop Fri 14 Nov evening.                                                                                                         |
| Portal deadline   | Sun 15 Nov 12:00 | Not ours. Slack only.                                                                                                                                          |
| Final onsite      | Sat 26 Dec       | FINAL-tagged items (section 3) built between 16 Nov and 20 Dec.                                                                                                |

## 3. What is built, in tiers

**TIER 1** core loop, before 8 Nov   **TIER 2** AI minimum, after 2 Nov gate   **TIER 3** only if all Tier 1 green by 6 Nov   **FINAL** 26 Dec   **NEVER / LATER** roadmap slide only

| \#  | Feature                                                                                                                                                                                                                                | Tier                                      | Exact behaviour                                                                                                                                                                                                                                                                                         | Done when (with number)                                                                                           |
|-----|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------|
| 1   | Offline map pack                                                                                                                                                                                                                       | **T1**            | One ward, about 1.5 × 1.7 km, PMTiles under 15 MB. 3 hospitals + 2 open spaces with source and verified date. "Download offline pack" step with progress bar and "Offline ready" indicator. Build date on screen. Bangla names as HTML markers, tile labels English (B5). GeoJSON fallback if S4 fails. | Airplane mode, force-close, reopen: map in **under 3 s**, PCAPdroid **0** outbound packets                        |
| 2   | One-tap SOS                                                                                                                                                                                                                            | **T1**            | One large button saves at once: UUID, GPS fix (or last fix, or manual pin), people = 1, situation = unknown. Optional second screen: people 1 / 2–5 / 6+, situation trapped / injured / fire / medical / other, 140-char note.                                                                          | Saved in **under 10 s** from app open; present after force-close and reboot                                       |
| 3   | Honest status chips                                                                                                                                                                                                                    | **T1**            | Four states, fixed text (section 4). Only the sync code advances a state; never backwards; a network failure changes nothing.                                                                                                                                                                           | State-machine unit tests pass incl. every illegal transition                                                      |
| 4   | Location honesty                                                                                                                                                                                                                       | **T1**            | Accuracy circle always. Banner over 100 m. Stores lat, lon, accuracy_m, captured_at, source (gnss / manual).                                                                                                                                                                                            | Location denied: manual pin works, SOS saves                                                                      |
| 5   | Hazard report                                                                                                                                                                                                                          | **T1**            | Tap a road, choose **blocked** or **flood**. Same offline queue with hazard_type and edge_id.                                                                                                                                                                                                           | Survives force-close; reaches gateway                                                                             |
| 6   | Gateway API                                                                                                                                                                                                                            | **T1**            | Next.js route handlers, SQLite WAL. Repeat POST returns original receipt. Validates body, 400 with reason, never 500. One row per edge with strongest state (B8).                                                                                                                                       | 10 POSTs → **1 row, 10 identical receipts**; malformed → 400                                                      |
| 7   | Verifier dashboard                                                                                                                                                                                                                     | **T1**            | List (SOS red, hazards amber), map, status strip, refresh every 5 s. Buttons: **Acknowledge** (SOS), **Confirm** and **Clear** (hazard). Clear needs a one-word reason. All behind the shared PIN. Server rejects illegal transitions.                                                                  | Report appears **within 5 s**; Confirm changes /api/hazards; Clear removes the edge on next sync; wrong PIN → 401 |
| 8   | Routing                                                                                                                                                                                                                                | **T1**            | Dijkstra on the packaged graph. Confirmed excluded, reported ×3. Undirected edge ids min(u,v)-max(u,v)-key (B7). User picks one of three nearest facilities. Fixed disclaimer line. Boxed in → plain shortest path in grey with hazards marked.                                                         | 20-node fixture passes; reroute on second phone **under 500 ms** after sync                                       |
| 9   | Freshness strip                                                                                                                                                                                                                        | **T1**            | "Hazards as of HH:MM · Gateway seen HH:MM / not seen". Sync every 5 s when reachable, 30 s otherwise, only while the app is open. One sync at a time, per-report try/catch (B9).                                                                                                                        | Gateway off: last-seen shown, nothing claims "sent"                                                               |
| 10  | Languages                                                                                                                                                                                                                              | **T1**            | One strings file, Bangla default + English, for SOS flow, chips, banners, help.                                                                                                                                                                                                                         | Toggle works offline; a Bangla speaker signs off every string                                                     |
| 11  | Help screen                                                                                                                                                                                                                            | **T1**            | Static: what each state means and does not mean; an SOS waits on the phone until a gateway is in range; a dead phone loses it, so tell a neighbour.                                                                                                                                                     | Opens offline                                                                                                     |
| 12  | Classifier                                                                                                                                                                                                                             | **T2**            | Gateway only, after the receipt is returned. Free text → `{type, severity, landmark, confidence}` validated against a schema. Low confidence or invalid → "unclassified". Keyword fallback when no key. Groq paced at 20 req/min, 3 s timeout, one retry (B11). Key only in gateway env.                | T11: key removed, every Tier 1 test still passes. Per-class F1 on 150 sentences reported, target macro-F1 ≥ 0.85  |
| 13  | Install profile snapshot                                                                                                                                                                                                               | **T3**            | Optional at install: household size, mobility need, attached to every SOS from that phone.                                                                                                                                                                                                              | Only after 6 Nov gate                                                                                             |
| 14  | Dashboard situation brief                                                                                                                                                                                                              | **T3**            | AI-generated 3-line summary of open incidents, labelled as such, linked to source rows.                                                                                                                                                                                                                 | Only after 6 Nov gate                                                                                             |
| 15  | Fire as point hazard                                                                                                                                                                                                                   | **T3**            | Point marker with 50 m avoid radius (×4 on edges inside it).                                                                                                                                                                                                                                            | Only after 6 Nov gate                                                                                             |
| 16  | /demo laptop page                                                                                                                                                                                                                      | **T3**            | Simulated gateway, labelled "SIMULATED", so a judge with no flag can see the loop.                                                                                                                                                                                                                      | Stretch; the video is the primary artefact                                                                        |
| —   | Corroboration, disputed state, duplicate SOS linking, voice SOS, per-person login with signing, HTTPS + local DNS, gateway health detail, 30-day deletion job, gateway key pinning, rate limits, safe check-in                         | **FINAL**        | Built 16 Nov – 20 Dec for the onsite final.                                                                                                                                                                                                                                                             |                                                                                                                   |
| —   | Rescue task board, volunteer availability, gateway-to-cloud sync, dispatched / station / resolved states, LoRa, drones, phone mesh, SMS, imagery AI, headcounts, medical inference, survivor chat with AI, native app, background sync | **LATER / NEVER** | One roadmap slide. Never described in the present tense.                                                                                                                                                                                                                                                |                                                                                                                   |

## 4. Locked contracts

**Report object (phone → gateway).** `{ id: uuid, kind: 'sos' | 'hazard', device_id: uuid, created_at: ISO, lat, lon, accuracy_m, location_source: 'gnss' | 'manual', people?: '1' | '2-5' | '6+', situation?: 'trapped' | 'injured' | 'fire' | 'medical' | 'other' | 'unknown', hazard_type?: 'blocked' | 'flood' | 'fire', edge_id?: string, note?: string (≤140), name?: string (SOS only, 1 to 60 code points), blood_group?: 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | 'unknown' (SOS only), age?: integer 0 to 120 (SOS only), lang: 'bn' | 'en', app_version }`. A hazard carrying `name`, `blood_group` or `age` is rejected with 400 (T16, 3 Nov 2026).

**Phone states and fixed chip text.** Five states, one chip each; exact text in both languages is in "State machine contract" below. Colours as before: `saved` amber · `gateway` blue · `acknowledged` green · `confirmed` green. `cleared` has no colour assigned yet.

**Gateway states.** `received` → `acknowledged` (SOS) or `confirmed` → `cleared` (hazard). Cleared edges are omitted from `/api/hazards`; the phone replaces its hazard list in one transaction, so the edge drops out on the next sync. Cleared rows keep their history and the reason.

**Endpoints.** `POST /api/report` · `GET /api/status/:id` · `GET /api/hazards` (one row per edge, strongest state) · `GET /api/reports` (PIN) · `POST /api/verify/:id` body `{state, reason?}` (PIN, rejects illegal transitions) · `POST /api/classify` (internal, Tier 2).

**Clocks.** Gateway sets `received_at` and orders by it. Phone sets `created_at`. Dashboard shows both; flags "phone clock ahead" if `created_at` \> `received_at` + 5 min.

### State machine contract (`src/lib/state.ts`, T02)

*Added 2 Nov 2026 on the team lead's approval. The code was first written on 1 Nov against decisions agreed in chat; this table was written afterwards to match it and then corrected.*

This is a **branched lifecycle**, not a linear delivery ledger. Delivery progress (`saved` → `gateway`) and incident disposition (`acknowledged`, `confirmed`, `cleared`) are different things: gateway receipt is not responder acknowledgement, hazard confirmation is not SOS acknowledgement, and clearing a hazard is not cancellation of anything.

- SOS: `saved` → `gateway` → `acknowledged`
- Hazard: `saved` → `gateway` → `confirmed` → `cleared`
- Hazard dismissed without confirmation (changed 2 Nov 2026, approved by the team lead): `saved` → `gateway` → `cleared`

`acknowledged` and `cleared` are terminal only within this MVP contract. Later tasks may add states.

| State | Report kind | Meaning |
|---|---|---|
| `saved` | both | Stored on this phone only. Written only by the Save action, never by `transition()`. |
| `gateway` | both | The gateway returned a receipt for this report. |
| `acknowledged` | SOS | A verifier has seen this SOS. |
| `confirmed` | hazard | A verifier confirmed this hazard. |
| `cleared` | hazard | An authorised verifier marked this specific hazard as cleared and recorded a reason. |

| Event | Moves | Evidence the **caller** must validate before calling |
|---|---|---|
| `gateway_receipt` | `saved` → `gateway` | A validated gateway response matched to the submitted report (id), carrying the receipt time. |
| `acknowledge` | `gateway` → `acknowledged` | Report kind is `sos`; the actor is an authorised verifier. |
| `confirm` | `gateway` → `confirmed` | Report kind is `hazard`; the actor is an authorised verifier. |
| `clear` | `gateway` or `confirmed` → `cleared` | Report kind is `hazard`; the actor is an authorised verifier; a reason is recorded. |

**Duplicates and stale events.** Applying the event that produced the current state returns that same state (`gateway` + `gateway_receipt` → `gateway`). Every other state/event pair throws, including stale or out-of-order events (`confirmed` + `gateway_receipt`), backward moves and cross-branch moves. Of the 20 pairs: 5 move (`gateway` + `clear` was added on 2 Nov 2026), 4 repeat, 11 throw. The synchronisation layer must catch these errors and handle duplicate or out-of-order responses without rolling state back and without crashing.

**What `transition()` does not do.** It checks lifecycle legality only. It does not authenticate anyone, prove that a receipt is genuine, know the report kind, store anything, or keep a history. The signature `transition(current: State, event: Event): State` is locked and takes no report kind, so `transition("gateway", "confirm")` is accepted for an SOS; that is a boundary limitation, not validity.

**Mandatory acceptance criterion for the caller / API layer (T03, T07, T11).** Before invoking `transition()` it must validate report kind, authorisation, and event evidence:

- A PIN value supplied by a client is not proof of authorisation.
- A response containing `node === "gateway"` alone is not sufficient proof of receipt. The caller validates the response and matches its receipt to the submitted report.
- `transition()` provides none of these security guarantees.

**Failed communication.** There is no network-failure event. A failed request leaves the stored state unchanged and never calls a success transition.

**Records.** Changing lifecycle state does not authorize deletion of receipt evidence. Persistent receipt and event history are outside T02.

**Chip text** (exact; one strings file; the Bangla text is the initial approved product copy, independent Bangla usability review is still pending):

| State | English | Bangla |
|---|---|---|
| `saved` | Saved on this phone. Waiting for connection. | এই ফোনে সংরক্ষিত আছে। সংযোগের অপেক্ষায়। |
| `gateway` | Received by ward gateway at HH:MM. | HH:MM-এ ওয়ার্ড গেটওয়ে রিপোর্টটি পেয়েছে। |
| `acknowledged` | A responder has seen this. | একজন উদ্ধারকর্মী এই রিপোর্টটি দেখেছেন। |
| `confirmed` | Confirmed by a verifier. | একজন যাচাইকারী বিপদের রিপোর্টটি নিশ্চিত করেছেন। |
| `cleared` | Marked cleared by a verifier. Area safety is not guaranteed. | একজন যাচাইকারী বিপদ কেটে গেছে বলে চিহ্নিত করেছেন। এলাকাটি নিরাপদ—এমন নিশ্চয়তা নেই। |

- **Unknown language or state.** `chipText` returns `null` for a language or state it does not know; it never throws and never falls back to another language.
- **`gateway` time.** HH:MM comes from the recorded gateway receipt (`received_at`, an ISO-8601 timestamp with a `Z` or numeric offset), shown in Asia/Dhaka time. It is never the current time or render time. If no valid receipt time exists, no gateway chip text is produced; a time is never invented.
- **`cleared` meaning.** An authorised verifier marked this specific hazard as cleared and recorded a reason. It does not certify the surrounding area, erase the report, or establish a safe route.
- **`cleared` display.** The phone shows this chip only after receiving the corresponding validated update. Until then it keeps its last-known state. Synchronisation is not part of T02.

### Gateway API contract (T03)

*Added 2 Nov 2026 before any T03 code, from the team lead's answers in chat. It fills gaps the sections above left open (receipt body, state words, the "four curls", PIN header). Awaiting the team lead's review of this text.*

**State words on the wire.** The DB, `/api/status` and `/api/hazards` use the gateway words `received`, `acknowledged`, `confirmed`, `cleared`. Routes map `received` to `gateway` only when calling `transition()`. T10 treats a `received` hazard as "reported" (×3).

**Receipt** (`POST /api/report`). Built once at first insert, stored as text, returned byte-for-byte on every repeat, with HTTP 200 for both the first POST and repeats:

```json
{"node":"gateway","id":"<report uuid>","state":"received","received_at":"<ISO-8601 UTC, ends in Z>"}
```

A repeat id with a different body returns the original receipt and changes nothing.

**Auth.** Header `X-Verifier-Pin`, compared in constant time against `VERIFIER_PIN`. A `VERIFIER_PIN` that is unset, empty, the placeholder `change-me`, or shorter than 8 characters is treated as unset: every PIN route returns 401. PIN is checked before anything else on a PIN route. This is a shared secret over plain HTTP in the preliminary (limitations slide), not proof of identity.

| Endpoint | Success | Failure |
|---|---|---|
| `POST /api/report` | 200, the receipt | 400 `{error, reason}` bad JSON or invalid report; 503 `{error:"unavailable"}` if storage fails |
| `GET /api/status/:id` | 200 `{node:"gateway", id, kind, state, received_at, locate_requested_at, server_time}` (`locate_requested_at` is null until a verifier asks, T17) | 400 not a UUID; 404 unknown id |
| `GET /api/hazards` | 200 `{as_of, server_time, hazards:[{edge_id, hazard_type, state, received_at, report_count}]}` | none expected |
| `GET /api/reports` (PIN) | 200 `{as_of, reports:[...]}` newest `received_at` first; rows do not include `device_id` | 401 |
| `POST /api/alert/:id` (PIN, T17) | 200 `{id, locate_requested_at}`; a repeat returns the first time and writes nothing | 401; 400 bad id; 404 unknown id; 422 not an SOS; 503 storage |
| `POST /api/verify/:id` (PIN), body `{state, reason?}` | 200 `{id, state, state_changed_at}` | 401; 400 bad body / `state` not one of acknowledged, confirmed, cleared / bad reason; 404 unknown id; 422 wrong report kind; 409 illegal transition |

- **Never 500.** Bad input is 400 with a reason. A storage fault is 503 so a phone retries and does not mark the report malformed (T13 marks 400s as malformed).
- **Validation (`POST /api/report`).** Object body of at most 16 KB, enforced while the request stream is read: reading stops and the stream is cancelled once 16 KB is exceeded, whether or not a `Content-Length` header was sent. `id` and `device_id` are lowercase UUIDs (as `crypto.randomUUID()` makes them; uppercase would let one report become two rows); `kind` is `sos` or `hazard`; `created_at` is ISO-8601 with `Z` or an offset; `created_at` is between 2020-01-01 and 2099-12-31 (a wide range; the phone clock is not otherwise judged here, see Clocks); `lat` in [-90, 90], `lon` in [-180, 180], `accuracy_m` between 0 and 100000, all finite numbers; `location_source` is `gnss` or `manual`; `people`, `situation`, `hazard_type` are the enum values in the report object when present; `note` is at most 140 Unicode code points; `edge_id` (hazard only) is, after trimming surrounding whitespace, a canonical edge id `min-max-key` (two different positive integer node ids, smaller first, then a numeric key, at most 64 characters) **and an edge that exists in `public/graph.json`**; a reversed, malformed, blank or unknown id is 400 `invalid_report` with a reason starting `edge_id:`, and nothing is stored (R12, 3 Nov 2026). A repeat POST of an already stored report still returns its original receipt. If the graph file cannot be read the gateway answers 503 for a hazard, never accepts it unchecked; `lang` is `bn` or `en`; `app_version` is 1 to 32 characters. A `hazard` needs `hazard_type` and `edge_id`; an `sos` must not carry either. Unknown extra fields are ignored. The ward bounding box is not checked (it does not exist yet).
- **`/api/hazards`.** Hazard reports in state `received` or `confirmed` only (`cleared` omitted), one row per `edge_id`. `state` is the strongest on that edge (`confirmed` beats `received`), `hazard_type` is from the newest report at that state, `received_at` is the earliest `received_at` among reports at that state (for the age display), and `report_count` is the number of non-cleared reports on the edge.
- **Verify.** Body `state` `acknowledged`, `confirmed`, `cleared` map to events `acknowledge`, `confirm`, `clear`. `acknowledged` needs an `sos`; `confirmed` and `cleared` need a `hazard`. `clear` needs a one-word `reason` (no whitespace, at most 40 code points). The check and update run in one transaction. Repeating the event that produced the current state returns 200 and changes nothing (the stored `state_changed_at` and `cleared_reason` stay as first set). **Clear is per edge.** `{state:"cleared", reason}` on a hazard report clears every open (`received` or `confirmed`) hazard report on the same `edge_id` in one transaction, each through `transition()` and each with its own event row, all with the same reason. A report that is already `cleared` is a repeat: nothing changes. A new report on that edge later is a new report and is not affected. `clear` is legal from `received` as well as `confirmed`, so a verifier can dismiss an unconfirmed report; it does not require confirming it first.

**Event log (added after the T01-T03 audit).** Table `report_events(id, report_id, event, from_state, to_state, at, reason)`. A row is written in the same database transaction as every report insert (`gateway_receipt`, from_state empty, to `received`) and every state change (`acknowledge`, `confirm`, `clear`). If the event row cannot be written, the report insert or state change is rolled back. Repeats, rejected requests and repeat POSTs write nothing. Rows are never updated or deleted by the gateway. There is no actor yet: the shared PIN does not identify anyone (per-person login is FINAL).

**`server_time`.** `GET /api/status/:id` and `GET /api/hazards` carry `server_time`, the gateway clock at the moment of the response (ISO-8601 UTC), so a phone can compare it to its own clock. POST receipts are unchanged and stay byte-identical across repeats.

**Operations (added after the T01-T03 audit).**

- Every `/api/*` route exports `runtime = "nodejs"` and `dynamic = "force-dynamic"`.
- The schema enforces which states a kind may hold: an `sos` is `received` or `acknowledged`; a `hazard` is `received`, `confirmed` or `cleared`. SQLite foreign keys are on. For a file database the gateway checks that WAL mode really took effect and refuses to run if it did not.
- The schema carries a version (`PRAGMA user_version`, now 4: reports plus report_events; version 3 added the SOS-only `name`, `blood_group`, `age` columns, with a CHECK that a hazard row cannot hold them; version 4 added `locate_requested_at` and the `locate` event for T17). A database file from an older schema is refused with a clear error and is never silently replaced or emptied. There is no migration before the first accepted release: move the old file aside.
- A method a route does not support answers 405 with a JSON body, an `Allow` header and `Cache-Control: no-store`. It does not open the database or check the PIN. An unknown path under `/api/` still gets Next.js's own HTML 404 (which is `no-store`).
- `DB_PATH` is resolved to an absolute path (relative paths resolve against the directory the server was started from). The path is printed when the database opens at server start.
- On a 503 the only thing logged is the route and an error code, for example `[quakeshield] /api/report 503 QS_DB_OPEN`. Bodies, PINs, coordinates and notes are never logged.

**The four curls and three checks (T03 Done-when).** `GW=http://localhost:3000`, PIN `$PIN`, run against `npm run build && npm start`:

```bash
# 1. save a hazard report -> 200, the receipt
curl -si -X POST $GW/api/report -H 'Content-Type: application/json' -d '{"id":"3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01","kind":"hazard","device_id":"9d1e7a52-0c3b-4f48-8a6e-5b2f7c9d3e10","created_at":"2026-11-02T10:00:00Z","lat":23.7465,"lon":90.3760,"accuracy_m":12,"location_source":"gnss","hazard_type":"blocked","edge_id":"100-200-0","lang":"en","app_version":"0.1.0"}'
# 2. read its status -> 200, state received
curl -si $GW/api/status/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01
# 3. hazards -> one row, state received
curl -si $GW/api/hazards
# 4. verifier confirms -> 200, state confirmed; /api/hazards now shows confirmed
curl -si -X POST $GW/api/verify/3f2b1c9e-5a7d-4e61-9b0a-2c8d4f6e1a01 -H "X-Verifier-Pin: $PIN" -H 'Content-Type: application/json' -d '{"state":"confirmed"}'
```

- Check A: the same POST as curl 1, ten times, gives 1 row and 10 byte-identical receipts.
- Check B: a malformed body gives 400 with a reason.
- Check C: curl 4 with a wrong or missing PIN gives 401.

### Invariants (paste into CLAUDE.md)

1.  Only the Save action writes `saved`. Only the sync code writes `gateway`, and only when the response has `node = 'gateway'`.
2.  States never move backwards. A network failure changes nothing.
3.  The SOS path (map, GPS, save, queue, routing) has zero dependency on the model, the gateway or the internet.
4.  IDs are generated once at save and reused forever. A retry is the same POST.
5.  `/api/*` is never cached by the service worker.
6.  Model failure, timeout or low confidence yields "unclassified", never a guess shown as fact.
7.  No UI text says sent, delivered, help is coming, safe route, or real-time.
8.  Every hazard shows its state and age. "No reports" never means "clear".
9.  Only a verifier can set `confirmed` or `cleared`. Automation can only raise a penalty.

## 5. Bottleneck decisions carried forward

| ID    | Bottleneck                                            | Decision                                                                                                                                                                              |
|-------|-------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| B1    | Secure context on http://192.168.x.x                  | Preliminary: Chrome flag `unsafely-treat-insecure-origin-as-secure` on team phones. Final: real cert + local DNS. On the limitations slide.                                           |
| B2    | Windows hotspot needs internet                        | Gateway chosen by spike S2: (a) spare Android hotspot, (b) laptop with loopback adapter, (c) travel router. Hotspot power-saving off, port 3000 open, 2.4 GHz, IP printed at startup. |
| B3    | Android drops Wi‑Fi with no internet                  | Demo phones: airplane mode with Wi‑Fi on; `captive_portal_detection_enabled 0` via adb as demo prep. Final: gateway answers the connectivity check itself.                            |
| B4    | PMTiles Range requests from cache                     | Explicit "Download offline pack" step; range plugin on; pack under 15 MB; GeoJSON fallback.                                                                                           |
| B5    | Bangla tile labels break                              | Bangla via HTML markers and list rows; tiles stay English; said on the slide.                                                                                                         |
| B6/B7 | osmnx bbox order; directed edges                      | Pin version; `bbox=(west, south, east, north)`; one undirected edge per segment, id `min(u,v)-max(u,v)-key`. T8 proves it.                                                            |
| B8    | Reported overwrites confirmed                         | Server: one row per edge, strongest state wins. Phone: replace list in one transaction. T9 proves it.                                                                                 |
| B9    | Sync fragility                                        | One sync at a time; status checked on every call; per-report try/catch; persistent storage requested; IndexedDB errors surfaced. T13 proves it.                                       |
| B10   | Verify endpoint on a shared origin                    | Shared PIN; server rejects illegal transitions; on the slide.                                                                                                                         |
| B11   | Groq free-tier limits                                 | Evaluation paced at 20 req/min; 3 s timeout; one retry; fallback always.                                                                                                              |
| B12   | Chrome may not fully install offline                  | Don't depend on standalone mode; record what each phone does.                                                                                                                         |
| B13   | Demo environment                                      | Never-sleep power plan, printed IP, firewall rule, spare gateway, raw backup video.                                                                                                   |
| B14   | Wrong confirmation can't be undone                    | **Closed:** Clear button with reason, Tier 1 item 7.                                                                                                                                  |
| B15   | Gateway impersonation (anyone can broadcast the SSID) | Accepted in preliminary, on the slide. Final: gateway public key pinned on first contact.                                                                                             |

## 6. Tests, with thresholds

| \#    | Test                                                                                                                           | Pass threshold                                                                            |
|-------|--------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| S1–S7 | Spike (secure context, gateway option, Wi‑Fi hold 10 min, PMTiles offline, Bangla label test, osmnx graph, two phones at once) | S1–S4 on ≥ 2 phones; S7 both phones answered within 5 s                                   |
| T1    | Install on gateway Wi‑Fi, airplane mode, open from home screen                                                                 | Map in \< 3 s; 0 outbound packets                                                         |
| T2    | Save SOS offline, force-close, reopen, reboot                                                                                  | Present, amber; save took \< 10 s                                                         |
| T3    | Join gateway with 3 queued reports                                                                                             | All blue within 30 s with gateway time                                                    |
| T4    | POST same id ×10                                                                                                               | 1 row, 10 identical receipts                                                              |
| T5    | Kill gateway mid-sync, restart                                                                                                 | 0 lost, 0 duplicated                                                                      |
| T6    | Confirm on dashboard; wrong PIN                                                                                                | Second phone reroutes \< 500 ms after sync; wrong PIN → 401                               |
| T7    | Gateway off, open app                                                                                                          | Chips unchanged; last-seen shown; no "sent"                                               |
| T8    | Confirm one direction of a two-way street                                                                                      | Both directions excluded                                                                  |
| T9    | Confirmed and reported on same edge                                                                                            | Stays confirmed on every phone                                                            |
| T10   | Walk test in the ward                                                                                                          | Farthest successful sync distance and conditions recorded (no target; it's a measurement) |
| T11   | Remove model key                                                                                                               | All Tier 1 tests still pass; reports show "unclassified"                                  |
| T12   | Gateway battery runtime                                                                                                        | Hours recorded with device named; target ≥ 4 h laptop / 8 h Pi                            |
| T13   | One malformed report in the queue                                                                                              | Others still sync; malformed gets 400 and is marked on the phone                          |
| T14   | **New:** Clear a confirmed hazard                                                                                              | Edge returns to routing on every phone's next sync; reason stored                         |
| E1    | Classifier on 150 sentences                                                                                                    | Macro-F1 reported with confusion table; target ≥ 0.85; "unclassified" rate reported       |

## 7. Schedule and owners

| Role      | Name             | Owns                                                                                                 |
|-----------|------------------|------------------------------------------------------------------------------------------------------|
| Frontend  | \_\_\_\_\_\_\_\_ | Items 1–5, 8–11: map, SOS, chips, location, hazard form, routing, strip, strings, help               |
| Backend   | \_\_\_\_\_\_\_\_ | Items 6–7: gateway API, SQLite, dashboard, PIN, Clear; spike S2/S7; B2/B3/B13                        |
| Data + AI | \_\_\_\_\_\_\_\_ | Map pack, osmnx graph, facility list; item 12 classifier; the 150 sentences; E1                      |
| Team lead | \_\_\_\_\_\_\_\_ | This document, submission form, Bangla string sign-off, video, summary, limitations slide, saying no |

| Dates               | Work                                                                                                                                                                                          | Gate                      |
|---------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------|
| Thu 30 – Fri 31 Oct | Finish or record spike S1–S7. Choose gateway device. Walk the ward, fix OSM lanes, fix bbox. Names in the roles table. Confirm submission form fields. Fill in "how it's done today" sources. | Spike, 31 Oct             |
| Sat 1 – Sun 2 Nov   | Items 1, 2, 3, 4, 6, 11. Map renders offline; SOS saves and survives reboot; gateway API passes curl; join Wi‑Fi → chip turns blue.                                                           | **Offline core, 2 Nov**   |
| Mon 3 – Wed 5 Nov   | Items 5, 7 (incl. Clear), 8, 9. Data+AI starts item 12 in isolation; sentence collection begins (10 per person per day).                                                                      |                           |
| Thu 6 Nov           | Item 10 strings, Bangla sign-off. Tier 1 review: all green → Tier 3 allowed; else cut.                                                                                                        | Stretch decision, 6 Nov   |
| Fri 7 – Sat 8 Nov   | Tier 3 if allowed (in order 13 → 14 → 15 → 16). Classifier integrated and T11 passing.                                                                                                        | **Freeze, 8 Nov**         |
| Sun 9 – Mon 10 Nov  | T1–T14 on real phones, screenshots and logs. E1 scored. Bug fixes only. Raw backup recording of the loop.                                                                                     | **Working model, 10 Nov** |
| Tue 11 – Wed 12 Nov | Shoot and edit the video. Fill the summary's results table with measured numbers. README, demo script, .env.example, license, test results.                                                   | Video + summary, 12 Nov   |
| Thu 13 Nov          | Submit. Hard stop Fri 14 Nov.                                                                                                                                                                 | **Submit**                |

**Cut order if time runs short:** Tier 3 → dashboard map (keep the list) → Bangla polish → classifier evaluation extras (keep F1, drop the confusion table). **Never cut:** offline map, one-tap SOS, honest chips, Clear button.

## 8. How it's done today (the gap the brief flagged)

| Today                                                  | What it gives                             | What it can't do after a quake                                                       |
|--------------------------------------------------------|-------------------------------------------|--------------------------------------------------------------------------------------|
| 999 national emergency line                            | Voice dispatch to police, fire, ambulance | Needs a working cell network; no location data, no queue, no status                  |
| Google Android Earthquake Alerts                       | Seconds of early warning before shaking   | Ends when the shaking starts; nothing for the hours after                            |
| Facebook, WhatsApp, Messenger                          | Mass sharing of road and damage news      | Needs internet; verified and false reports look identical; no routing                |
| Bridgefy / Briar (phone-to-phone)                      | Short-range offline chat                  | No map, no SOS structure, no responder side; shows a tick when a nearby phone got it |
| FSCD and BDRCS field teams, Urban Community Volunteers | Trained responders in many wards          | Arrive with no digital picture of who is where; rely on word of mouth                |
| Word of mouth                                          | Works with no power                       | Doesn't travel; no record; no way to reach anyone not in earshot                     |

**Verify before submission:** current 999 service description (police.gov.bd / dmp.gov.bd); Google's Android Earthquake Alerts coverage of Bangladesh (Google support page); Bridgefy's status-indicator behaviour (screenshot); FSCD UCV programme page.

## 9. Deliverables

- **Video, ~2.5 min, two acts.** Act 1 (gateway online): a Bangla hazard note typed, classifier labels it, verifier sees the label. Act 2 (uplink cut): airplane mode, one-tap SOS, amber chip, join Wi‑Fi, blue chip, verifier Confirms a road, second phone reroutes, gateway killed, new SOS stays amber, gateway back, blue. Closing card: measured numbers from T1–T14 and E1.
- **One-page summary** (drafted 27 Oct) with the results table filled from the test log. Present tense only for Tier 1 and 2 items that passed.
- **Repository:** README with three-command run, demo script, test results with screenshots, limitations, `.env.example` with no keys, sample data, map build scripts with OSM attribution, license, unit tests on push, video link.
- **Limitations slide, verbatim:** HTTP with a Chrome flag on test phones · shared verifier PIN · one gateway, one street of reach (T10 figure) · classifier needs internet and a key; judges' copies use keyword fallback · no corroboration or disputed state yet · a dead phone loses its SOS.

**The one best solution, in one sentence.** Build the eleven Tier 1 items and the classifier exactly as specified, pass fourteen tests with numbers by 10 Nov, add the Clear button so no verifier decision is irreversible, frame it as Climate Shield (earthquake first, flood proves the engine), and submit on the 13th with a limitations slide that says every weak point before a judge does.

**Limitations additions (3 Nov 2026), verbatim:** name, blood group and age travel over plain HTTP behind a shared PIN, so a phone on the gateway Wi-Fi could read them · Medical ID is readable by anyone holding the phone, by design · the locate tone works only while the app is open · the local model is slower and less accurate than the cloud one, and its confidence is shown · demo data is simulated and labelled.

## 10. Window 2: 16 Nov – 26 Dec (final onsite)

| Weeks | Work |
|---|---|
| 16–22 Nov | Rest two days. Read any judge feedback. Walk-test T10 properly; a 2-hour drill with 5 phones; log every failure and fix those first. |
| 23–29 Nov | HTTPS + local DNS on the gateway (mkcert; gateway answers Android's connectivity check). Per-person verifier login replacing the PIN; audit log. Gateway public key pinned on the phone. A 30-minute demo to one responder group (UCV, BDRCS Dhaka or FSCD). |
| 30 Nov – 6 Dec | Corroboration (second device within 50 m / 2 h → ×6), stale (6 h, hollow marker, never auto-cleared), disputed (both reports kept). Duplicate SOS linking on the dashboard. |
| 7–13 Dec | Classifier on a quantised local model on the gateway (Gemma / Qwen 1–3B via llama.cpp); re-score the 150 sentences. Voice SOS: one button, 15 s blob, never transcribed. |
| 14–19 Dec | Second gateway on the demo table with a labelled simulated LoRa link. Rescue task board only if a responder partner exists. Freeze 19 Dec. |
| 20–25 Dec | Full test suite again. Drill #2. Rehearse the onsite demo ten times. Spare gateway, printed IPs, backup video. |
| 26 Dec | Onsite final. |

Still NEVER / LATER in window 2: drones, phone mesh, imagery AI, cloud backend.
