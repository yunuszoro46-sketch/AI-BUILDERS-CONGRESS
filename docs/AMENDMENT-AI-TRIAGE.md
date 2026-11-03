# Proposed amendment: AI-first web triage (needs the team lead's edit)

On 3 Nov 2026 the team lead chose **"Replace the plan"** for the AI-triage direction. `CLAUDE.md` and
`docs/MASTER-PLAN-v3.md` are the team lead's locked documents, so the edits below are **proposed here, not made**. When
you have applied (or changed) them, tell the next session and this file can be deleted.

## What changes

| Old | New |
|---|---|
| Offline-first earthquake SOS PWA for one ward, shown as a laptop simulation at `/demo` | **AI-assisted incident triage** for a rescue coordinator, a web-only demonstration on the same gateway |
| Survivor PWA, offline queue, service worker, real-phone roadmap | Not the focus. Built code stays (`queue.ts`, `sync.ts`, map, router); no new offline/PWA/mobile work |
| T13 classifier (`{type, severity, landmark, confidence}`) and T18 triage | Replaced by the `IncidentAssessment` contract and tasks AI-1 to AI-9 in `docs/TASKS.md` |
| `/demo` phone frames with a simulated radio (T21, T22) | Not required for this direction |
| Verifier PIN flow | Stays as built (it protects the AI endpoints and the dashboard data); no new PIN-acknowledgement work |

## Suggested edits to CLAUDE.md

- First paragraph: describe the product as AI-assisted incident triage for human responders on a web dashboard, with the existing gateway API.
- Invariants **3, 6, 7, 8, 9 stay as they are**. Invariant 3 now reads naturally as "the report-saving path never depends on the AI". Invariant 6 is enforced by `applyConfidenceFloor()` in `src/lib/assessment.ts`. Add one invariant: **10. The AI only annotates stored reports. It never changes a report, its state, or its audit trail, and every assessment says human review is required.**
- Locked contracts: add "`IncidentAssessment` and `POST /api/assess/:id`" (below).
- Layout: add `src/lib/ai/` (provider boundary), `src/lib/assessment.ts`, `src/lib/assessments.ts`.

## Contract added (plan section 4)

`IncidentAssessment` (snake_case, all fields required): `incident_type` (`building_damage | road_blockage | fire | injury | possible_trapped_people | utility_damage | other | unclassified`), `priority` (`urgent | high | medium | low | unknown`), `confidence` (0..1), `evidence` (up to 8 strings of at most 200 characters; empty only when `unclassified`), `missing_information` (up to 8), `possible_related_report_ids` (up to 5, each must be the id of a real nearby report, never the report itself), `recommended_human_action` (one short sentence), `requires_human_review` (always `true`).

`POST /api/assess/:id` (header `X-Verifier-Pin`, body ignored): 200 `{report_id, report_version, status: "ok"|"unavailable", assessment, provider, model, prompt_version, failure_reason, attempts, cached, created_at, assessed_at}`; 400 bad id; 401; 404; 429 `{error: "rate_limited"}` (demo throttle); 503. With no provider configured the answer is 200 `status: "unavailable"`, `failure_reason: "not_configured"`, `provider: null`, the safe fallback, and nothing is stored.

Rules: an assessment below confidence 0.6 is stored as `unclassified` / `unknown`. Output containing certainty about safety, rescue, or trapped people is refused and replaced by the safe fallback. Reports are never merged, deleted or re-stated by the AI. Schema version 5 adds the `assessments` table (`docs/SCHEMA.md`).

## Not done by this direction change (on purpose)

No real model provider yet (Gemini first, then optional Groq); no image upload (the report contract has no image field and a 16 KB cap, so images need a separate bounded endpoint); no PIN limiter (D3, deferred); no automatic assessment on report creation yet (AI-3b).
