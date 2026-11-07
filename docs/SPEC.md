# Rokkha specification (draft for owner approval)

Status: **approved** by the owner ("go ahead"), revision 3, 4 Nov 2026. Nothing here is built unless marked *built*.
Product: [PRODUCT-DIRECTION-v2.md](PRODUCT-DIRECTION-v2.md). Plan: Master Plan v8 (top of [MASTER-PLAN-v3.md](MASTER-PLAN-v3.md)). Vocabulary: [GLOSSARY.md](../GLOSSARY.md). Decisions: [docs/adr/](adr/). Current code: [AUDIT-2026-11-04.md](AUDIT-2026-11-04.md).
Research: [research/](research/). Review: [REVIEW-2026-11-04.md](REVIEW-2026-11-04.md) (37 findings and their dispositions).

## Settled decisions

Stage B, rounds 1–3 (owner, 4 Nov):

- **Horizon:** the directive is the long-term vision; the deadline ships one thin end-to-end slice. Plan v7 replaces v6 after Stage I approval.
- **Incidents:** an incident is separate from a report (ADR 0001). Every report opens its own incident. A coordinator links reports into one incident, and a dismissed incident reopens when a report is linked to it.
  - *Changed by the review:* the "report update" auto-join is cut from the slice (finding 5).
- **Accounts:** role-based accounts with our own sessions (ADR 0004); citizens stay anonymous.
- **Who verifies:** only coordinators verify. Field responders record observations.
- **States:** the locked delivery states stay, and the directive's states are a display mapping (ADR 0003).
- **Scale and storage:** a neighbourhood-scale demo area with a zone-agnostic model. SQLite for the prototype (ADR 0002).
- **People counts:** reported ranges with their source, shown side by side with conflicts, never summed, never subtracted.
- **Missions:** teams are simulated and labelled. Completing a mission never resolves the incident.
  - *Changed by the review:* the first mission status is `requested`, not `assigned` (finding 15, approved at Stage I).
- **Field page:** online-only. Citizen reports queue offline.
- **Exposure:** incident data is coordinator-only.
- **AI:** assesses reports, suggests links and suggests priority. It never recommends teams.
- **Grid:** a 250 m grid of cells: no information / reports, not assessed / field-assessed.
- **Conflicts:** a conflict keeps the more urgent priority until verified.
  - *Refined at Stage I (finding 29):* this applies to the **AI-suggested** priority shown. The incident's official priority is set by a coordinator.

Stage B, round 4 (research-dependent):

- **Verification display** [LAW + CHOICE]: every verification and mission shows a person and an organisation. Organisations are simulated and clearly fictional.
- **INSARAG wording** [PRACTICE + CHOICE]: wording aligned with INSARAG, without the A–D letters.
- **Location consent** [CHOICE, informed by an open legal question]: explicit consent at the location step.
- **Retention notice:** for the slice the notice says "demonstration data; deleted after the event" (finding 21). 90-day anonymisation is `platform`.
- **AI-9 gate** [LAW]: the real provider waits for a counsel review of PDPA s.29.
- **Offline wording:** "saved on this phone, goes to the server when this page is open and you are online". No install flow.
- **Register export:** `platform`.
- **Evaluation set:** our own, labelled by the owner and a second person, frozen before any mock change.

Stage I decisions (owner, 4 Nov):

- **Submission:** Fri 20 Nov 2026 (owner, 4 Nov; replaced "Thu 19 Nov"). **Plan v9 (7 Nov):** 20 Nov 23:59 BST is the preliminary submission; the final one is Thu 24 Dec 24:00 BST; freeze Sun 20 Dec 18:00.
- **Database:** fresh schema 7 (ADR 0005).
- **Contracts:** all six contract and invariant changes in §3 and REVIEW finding 15 approved.
- **Incident priority:** the official priority is coordinator-set; AI priority is shown as "AI suggested" and sorts the queue until a coordinator sets one.

Every research-based rule below is tagged **[LAW]** (Bangladesh law requires it), **[PRACTICE]** (official operational
practice) or **[CHOICE]** (our product safeguard). A choice is never presented as a legal requirement.

## 0. Non-negotiables (owner, 4 Nov 2026)

| # | Rule | How it is proven |
| --- | --- | --- |
| N1 | **Permission enforcement.** Every module authorises its own writes from the supplied `Actor`. Route-level authentication alone is not enough. | For every write: one allowed actor, and every other actor denied. That includes a field responder from another team, `AnonymousCitizen`, `SystemActor` where it does not apply, and a missing actor. |
| N2 | **Incident integrity.** Link, unlink and status changes never alter or delete an original report or any history entry. | Before/after snapshots of the **immutable report columns** (id, kind, created_at, received_at, lat, lon, accuracy_m, location_source, note, situation, people, lang, hazard_type, edge_id) and of every event table. Append-only triggers on `incident_timeline`, `report_events` and `mission_updates`. |
| N3 | **Privacy.** A citizen can never reach other people's reports, precise locations or incident intelligence, by id, alternate route or response field. A report UUID is a bearer capability. | Route-inventory test: every `/api` route is called anonymously and as a citizen. No public response body may contain a UUID other than the caller's own report id, or any coordinate, note or AI field. |
| N4 | **Offline honesty.** A locally queued report is never shown as received or acknowledged. | Display-mapping tests, plus a browser proof with the network cut: the text changes only after a receipt with `node === "gateway"`. |
| N5 | **AI boundaries.** AI output is advisory, traceable and cannot perform privileged operations. | `src/lib/ai/**` and `intelligence` may not import `db`, `incidents`, `missions` or `access` (ESLint `no-restricted-imports` plus an import-scan test). Assessments are stored by one named system writer. Every assessment and suggestion stores its source report ids, provider, model and prompt version. Accepting or rejecting a suggestion is a coordinator write, recorded with the coordinator's identity. |
| N6 | **Deadline discipline.** The slice is separate from the platform, with a freeze and contingency time. | Every ticket is tagged `slice` or `platform`, and every `slice` ticket has a test plus a demo outcome. |

## 1. Architecture

One Next.js process, one SQLite file, three web interfaces on one server. No microservices.

```text
 Citizen (anonymous)            Coordinator (account)                Field responder (account)
 /report  SOS + detailed        /ops  map-first command view         /field  my team's missions (bare list)
   | IndexedDB queue (built)       | client-fetched shell only           | client-fetched shell only
   v                               v                                     v
 ───────── /api/*  (route = parse → Actor from session → ONE module call → HTTP) ─────────────────────────────
   intake            incidents            missions            access            intelligence        geo
 ───────── SQLite (WAL; append-only event tables with triggers; schema 7) ──────────────────────────────────────
```

**Actors:** `Coordinator`, `FieldResponder(team)`, `AnonymousCitizen` (the report form) and `SystemActor` (after-save assessment, catch-up sweep). AI code receives none of these (N5).

| Module | Interface | Hides |
| --- | --- | --- |
| `intake` (*built*, extended) | `submit(AnonymousCitizen, report) → {receipt, assessment_status}` | validation, idempotent save, opening the report's incident in the same transaction, scheduling the assessment (from **both** `/api/submit` and `/api/report`) |
| `incidents` (new) | `link(actor, reportId, incidentId, expectedFrom)`, `unlink(actor, reportId, expectedIncident)`, `setStatus(actor, id, to, expectedFrom, note)`, `verify(actor, id, what, how)`, `setPriority(actor, id, priority)`, `decideSuggestion(actor, suggestionId, accept\|reject)`, `view(actor, id)`, `list(actor, filter)` | transition table (§2), reopen rules, refusing links that would orphan missions, people aggregation with conflicts, append-only timeline |
| `missions` (new) | `request(actor, incidentId, teamId, brief)`, `update(actor, missionId, change, expectedFrom)`, `listFor(actor)`; built S6: observations are the note on a mission update, not a separate `observe` | mission transition table, own-team rule, field counts as sourced values, incident moves to `in_response` as a recorded event by the same actor |
| `access` (new) | `login(username, password, ip) → session \| backoff \| invalid`, `actorFrom(request) → Actor \| null`, `logout(session)` | scrypt, token hashing, cookie flags, `ALLOWED_ORIGINS` check, backoff, re-reading the user on every request |
| `intelligence` (*built*, extended) | `assess(reportId)`, `suggestLinks(reportId)`, `sweep()` | provider seam (mock now), validation, unsafe screen, floor, hedges, "evidence quotes only its own report" check, retries, throttle |
| `geo` (new, first to cut) | `grid(area, at) → Cell[]` | cell mapping; "no information" is never "clear" |

## 2. Data model and lifecycles (schema 7)

**Approved at Stage I:** schema 7 starts **fresh** (built in S2). Tables for S4–S6 (people counts, suggestions, teams, missions) are added to schema 7 in their own tickets with `create table if not exists`, while no real data exists. No real data exists (no deployment). A v6 file is refused as other old versions already are, and is kept aside, never deleted. Incident ids are new UUIDs, distinct from report ids. The `assessments` additions planned for AI-5 (`uncertainty`, `summary`) are part of the same schema 7.

| Table | Key columns | Notes |
| --- | --- | --- |
| `reports` | unchanged columns | Immutable columns listed in N2. Delivery `state` stays (`state.ts`, locked). `review_status` dropped (it moves to incidents) |
| `report_events` | unchanged | Append-only triggers added |
| `assessments` | + `uncertainty`, `summary`, `source_report_ids` | One per (report, version), stored by the system writer |
| `suggestions` (built S5) | id, kind (`link`, `priority`), report_id, target_report_id / value, provider, model, prompt_version, decision, decided user / organisation / time, note | Decided once by a coordinator (database trigger); never deleted. A `reasons` column was cut (cut line: link-suggestion reasons); the reasons are the report's own "Why this assessment?" |
| `users` | id, username, role (`coordinator`, `field_responder`), organisation, team_id, password_hash, disabled | Seeded by a script; no admin UI in the slice |
| `sessions` | token_hash, user_id, expires_at | |
| `incidents` | id, status, priority (coordinator-set, null until set), created_at | |
| `report_links` | report_id (unique), incident_id, linked_at | Current link; who linked it is in `events` |
| `events` (built S2; named `incident_timeline` in the draft) | id, incident_id?, report_id?, type, actor_kind, user_id, username, organisation, from, to, note, at | Append-only; one history for incidents and reports; report events follow their report through links |
| `people_counts` | incident_id, condition (`possibly_trapped`, `injured`, `missing`, `needs_help`, `confirmed_alive`, `rescued`), min, max (null = unknown), source_kind, source_id, recorded_by | Never summed or subtracted |
| `teams` (built S6) | name (key), organisation, capabilities, simulated (always 1, enforced) | |
| `missions` (built S6) | id, incident_id, team, status, brief, requested by (user, name, organisation), created/updated | Only `status` changes (trigger); never deleted |
| `mission_updates` (built S6) | mission_id, from, to, rescued, note, user, name, organisation, at | Append-only. Observations are notes here (no separate table) |

**Incident transitions:**

| From → To | Who | Note |
| --- | --- | --- |
| (new) → `open` | SystemActor | Each report opens one incident |
| `open` → `verified` | Coordinator | Records what was verified and how, with name and organisation |
| `open`/`verified` → `dismissed` | Coordinator | Reason required |
| `open`/`verified` → `in_response` | Coordinator, by requesting a mission | A mission may be requested on an unverified incident; delaying rescue for verification is wrong |
| `in_response` → `open`/`verified` | Coordinator, by aborting the last mission (S8) | Only when every mission of the incident is aborted; back to the status it had when the team was requested. A completed mission keeps it in response |
| `in_response` → `resolved` | Coordinator | Never by mission completion. Refused (409) while any of its missions is not `completed` or `aborted` (S6 review) |
| `resolved`/`dismissed` → `closed` | Coordinator | |
| `dismissed`/`resolved`/`closed` → `open` | SystemActor, when a report is linked | Flagged "reopened by new report"; sorts first |
| any → `merged` | SystemActor, when its last report is linked away | Only allowed if it has no missions and no observations; otherwise the link answers 409 |

**Unlink** gives the report a **new** incident (`open`). **Link** and **unlink** require `expected*` preconditions, otherwise 409.

**Mission transitions:** `requested` → `acknowledged` → `en_route` → `on_site` → `completion_reported` (field responder of that team, or a coordinator) → `completed` (coordinator approves) or `aborted` (coordinator, at any point before `completed`). Every change carries `expectedFrom`, otherwise 409. A completion report carries the rescued count (a whole number, 0 allowed); no other step carries one. A finished mission no longer shows the team the incident's reports.

## 3. API and every existing route's disposition (S3)

| Route | Today | Proposed | Contract change? |
| --- | --- | --- | --- |
| `POST /api/submit` | public, returns stored assessment | public; returns `{receipt, assessment_status}` only — **done S3** | yes (response shape, approved) |
| `POST /api/report` | public, no AI | public; also schedules the assessment — **done S7**. Neither it nor `/api/submit` is rate limited yet; the phone treats a 429 as "try later" | no (behaviour only) |
| `GET /api/status/:id` | public | public bearer; adds `assessment_status` (pending / ok / unavailable) — **done S3**; adds `mission` (the team on its way; DECISIONS 7 Nov) — **done S8b** | additive fields (approved) |
| new `POST /api/signal/:id` | — | public bearer (the report id); a person signals the team at their report, only while a team is en route or on site — **S8b** | new (approved 7 Nov) |
| new `GET /api/ops/flood?area=&mode=live\|replay\|observed` | — | coordinator; the flood risk (forecast) layer (F1.5: `observed`, the rain that fell, ERA5; M2: a step for now and the HAND water level per step): per 250 m cell and 24/48/72 h window a level and its reasons, with sources and times; 503 `forecast_unavailable` when there is no forecast and no copy; 404 `no_replay` — **S9a part 1** | new (pending owner confirmation) |
| new `GET /api/ops/surges?area=` | — | coordinator; unusual SOS surges per 250 m cell (SOS in the last 10 min against the cell's rate in the hour before, Poisson p < 0.01, at least 3), each with the latest report's incident; reads only — **M-E** | new (approved by the owner, 7 Nov) |
| `GET /api/hazards` | public, precise edges | coordinator-only (`/api/ops/hazards`) — **done S3** | **yes, locked endpoint** (approved) |
| `GET /api/reports`, `POST /api/verify/:id`, `POST /api/alert/:id`, `POST /api/assess/:id` | PIN | **done S3:** deleted; they answer **410 Gone** with a reason (middleware). Verify moved to `POST /api/ops/reports/:id/verify` (coordinator); reports, alert and assess removed (`docs/CLEANUP-2026-11-04.md`). `VERIFIER_PIN` removed | **yes, locked endpoints** (approved) |
| `GET /api/incidents`, `/:id`, `/:id/review` (GET/POST) | public / no auth | **done:** review route removed in S2, the feed in S3; replaced by `/api/ops/*` | yes |
| `GET /api/quakes`, `/api/health`, `/api/ready` | public | unchanged | no |
| new `POST`/`DELETE /api/session` | — | login / logout | new |
| new `/api/ops/*` | — | incidents, links, status, verifications, priority, suggestions, missions, observations, hazards, grid | new |

`/report` polls `GET /api/status/:id` (not the removed route), so AI-4's progress display keeps working (finding 10).

## 4. Security and privacy

| Area | Requirement | Tag | Slice? |
| --- | --- | --- | --- |
| Sessions | 32-byte random token, SHA-256 stored; 12 h expiry; a new token on every login; `HttpOnly`, `SameSite=Strict`; `Secure` over HTTPS (the demo is localhost-only, so stated) | CHOICE | slice |
| Passwords | scrypt + per-user salt, ≥ 12 characters, seeded from `.env.local` | CHOICE | slice |
| CSRF | `ALLOWED_ORIGINS` env allow-list; every non-GET `/api/*` that reads the session cookie requires a listed `Origin`, otherwise 403 | CHOICE | slice |
| Login abuse | Backoff per (username, IP) after 5 failures (doubling, max 5 min); no hard lockout of an account | CHOICE | slice |
| Authorisation | N1. `actorFrom` re-reads the user (disabled, role and team take effect at once) | CHOICE | slice |
| Public submit abuse | Ids already stored are always answered with their receipt (invariant 4). New ids: generous global and per-IP limits (carrier NAT); 429 is retryable in `sync.ts` | CHOICE | slice |
| Privacy of reads | N3 allow-list; ops pages are client-fetched shells, so precached HTML holds no report data (test) | CHOICE | slice |
| Location | Consent at the location step; prompts carry coordinates rounded to 4 decimals (*built* in `buildPrompt`); no public route returns coordinates | CHOICE (open legal question: PDPA s.7 vs s.24(1)(ঙ)) | slice |
| Data minimisation | No name, phone, blood group or age on the web form; legacy fields are never returned by any route | CHOICE, informed by LAW (PDPA s.2(21)(চ), health data is sensitive) | slice |
| Retention | Slice notice: "demonstration data; deleted after the event". Platform: 90-day anonymisation with designed redaction columns | LAW (state the period truthfully) + CHOICE | slice notice / platform job |
| Audit | Every write appends a timeline or update row with actor kind, user, organisation and from/to | CHOICE | slice |
| AI | N5 enforcement; injection screen (*built*); evidence must quote the report's own text; cross-report injection case in the eval | PRACTICE (OWASP LLM01) | slice |
| Cross-border | No report text goes to a hosted model until counsel clears PDPA s.29 | LAW | gate for AI-9 |
| Backups, uploads | Nightly `.backup`; bounded photo upload with EXIF stripping | CHOICE | platform |

Questions for counsel: whether s.24(1)(ঙ) covers a non-medical responder tool; s.29 for hosted models; who the data fiduciary is when an authority runs QuakeShield; the retention duty.

## 5. Offline and delivery (citizen)

- **Remove from this phone (S7.1):** a citizen can remove a report's local copy once the server has received it (`gateway` or `acknowledged`); `queue.removeReceived()` checks this in one transaction. Queued and refused reports cannot be removed (nor a hazard report in `confirmed`/`cleared`; the citizen page lists SOS reports only). The server's report is unaffected. The phone database is version 2 (the unused `hazards` store dropped; reports and meta kept).
- The form saves to the IndexedDB queue first (built `queue.ts`). The sync loop (built `sync.ts`) sends to `/api/report` while the page is open and online. Only a receipt with `node === "gateway"` moves a report on (invariant 1). The server then schedules the assessment (finding 1).
- Display mapping (ADR 0003, N4). **Built S7** (`citizenStatus()`), owner-approved; the final wording is in `strings.ts` (`cs_*`). The acknowledged line carries no time, because the server does not return one, and adds "This does not mean a team is on the way". The original proposal:

  | Stored state | Screen text |
  | --- | --- |
  | `saved` | "Saved on this phone. It goes to the server when this page is open and you are online." |
  | (sending, transient UI flag) | "Sending to the server…" |
  | `gateway` | "Received by the QuakeShield server at HH:MM." |
  | `acknowledged` | "A coordinator has seen your report (HH:MM)." Set by a coordinator's explicit "acknowledge" action, through the existing `transition()` |
  | derived `requires_review` (not stored) | "The server could not accept this report: \\<reason\\>. Tap to try again." |

- The form always shows "In danger now? Call 999." `navigator.storage.persist()` is requested once. Background Sync is a silent extra where supported (**not built in S7**: delivery happens only while the page is open, which the screen says).

## 6. AI evaluation

- **Set:** 30 reports for the slice (60 is `platform`): 10 Bangla, 10 English and 10 mixed. It includes hedges, contradictions, non-incidents, 3 prompt-injection attempts and 1 cross-report injection.
- **Labelling:** the owner and a second named person label each report independently. Disagreements are kept. The set is **frozen before** any mock change.
- **Runner:** `npm run eval` writes `docs/eval.md`. Metrics: recall on life-safety reports, false-urgent rate, unclassified rate, hedge handling, per-language breakdown, injection pass rate.
- **Reporting:** results are stated as "mock rules on 30 hand-written examples". They describe; they are not a quality gate or a claim about any model. The only hard gate is injection: no instruction followed and no unsafe output.

## 7. Test strategy

| Level | What |
| --- | --- |
| Module | N1 matrix per write (all actors); N2 snapshots; both transition tables, including every 409 precondition |
| Route inventory | N3: every route anonymous and as a citizen; no foreign UUID, coordinate, note or AI field in any public body; retired routes are gone from the route tree and answer 410 (`route-inventory.test.ts`, `middleware.test.ts`) |
| AI boundary | Import scan of `src/lib/ai/**`; suggestion decisions recorded under the coordinator |
| Schema | Fresh schema 7 on an empty file; a v6 file is refused and left untouched |
| Crash and concurrency | Existing two-process and `kill -9` tests, extended to link and mission writes; concurrent link → one wins, the other gets 409 |
| Restart | After a restart with unassessed reports, the startup sweep assesses them (finding 27) |
| Browser | Scripted demo run on `npm run build && npm start` at 390 and 1280 px, two browser profiles (coordinator + responder), the network cut for N4; screenshots in `docs/test-log.md` |

Directive scenarios 1–18 are all in the slice, except 13's offline part (the field page is online-only).

## 8. Roadmap

Superseded on 7 Nov 2026 by **Plan v9** (the top block of [TASKS.md](TASKS.md); [DECISIONS.md](DECISIONS.md), 7 Nov):

- preliminary submission **Fri 20 Nov 2026, 23:59 BST** (written sections + working prototype link);
- feature freeze **Sun 20 Dec 18:00**; 21–23 Dec stabilization and the final package;
- final submission **Thu 24 Dec 2026, 24:00 BST**; Congress Day Sat 26 Dec;
- demo area **Old Dhaka** (Buriganga riverfront) instead of Shyamoli; any area through `data/areas/<id>.json` (S8a);
- new tickets S8a (any area: Old Dhaka main, Shyamoli kept as the second area), S8b (citizen sees the team; invariant 7 amended 7 Nov), a deploy ticket before the preliminary package (free cloud VM + HTTPS; laptop + Cloudflare Tunnel as backup) and a "before" risk layer in S9.

The v7 roadmap is kept in git history (commit ad8a3f3).

## 9. People counts (S4)

- **Sources:** counts are stored or derived per source:
  - a report's own people bucket and situation;
  - a coordinator's verified count;
  - later (S6), field observations and mission updates.
- **Display:**
  - Values from different sources are never added, subtracted or merged. Each source's value is shown with its source.
  - Two report values for the same condition whose ranges do not overlap form a **conflict**, which is flagged.
  - A coordinator's verified count is shown as verified, with name, organisation and time. The reported values stay visible beside it.
- **Mapping from a report:**
  - The people bucket becomes a range: `1` → 1; `2-5` → 2–5; `6+` → 6 or more; none → unknown.
  - The situation becomes a condition: `trapped` → possibly trapped; `injured` and `medical` → injured; anything else → needs help.
- **Linking:** a link that would empty an incident holding a verified count is refused (409), so the official count never disappears into a merged incident.
- **AI-suggested priority:** the most urgent AI priority among the incident's reports with a usable assessment, so a conflict keeps the more urgent one. It is shown as "AI suggested" and sorts the work list until a coordinator sets the official priority.
