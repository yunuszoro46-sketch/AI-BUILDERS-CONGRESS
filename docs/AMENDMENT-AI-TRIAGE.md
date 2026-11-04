# Amendment: AI-first web triage (plan v4 has landed; CLAUDE.md is still pending)

> **Historical (4 Nov 2026).** Kept as a record; it does not describe the current system. Current direction: plan v7 in `docs/MASTER-PLAN-v3.md` and `docs/SPEC.md`.

On 3 Nov 2026 the team lead chose **"Replace the plan"** for the AI-triage direction and then wrote **Master Plan v4** at the
top of `docs/MASTER-PLAN-v3.md` (commits `bf7368f` and `ab6f11c`, repo owner's account). Plan v4 says it is authoritative and
wins over older text. This file now records how the built code lines up with it, what still needs the team lead, and the
CLAUDE.md edits that are still proposed (`CLAUDE.md` is a locked document and has not been edited).

## Reconciliation with plan v4 (checked 3 Nov 2026)

| Plan v4 | Built code | Status |
|---|---|---|
| Section 7 `IncidentAssessment`: 8 incident types, 5 priorities, confidence, evidence, missing_information, possible_related_report_ids, recommended_human_action, `requires_human_review: true` | `src/lib/assessment.ts` | **Same fields, same enums** |
| Flow: validated and persisted report, AI assessment requested once, validated, **stored separately**, shown on a dashboard | `assessments` table beside `reports`; `POST /api/assess/:id`; once per report version | Matches (dashboard not built) |
| Section 6 safety rules (never declare safe or unsafe, never promise rescue, never confirm trapped people as fact, no silent merge, no state change) | Unsafe-claim screen refuses these in English and Bangla; related ids are suggestions only; no state or audit write | Matches (the screen is pattern-based, a best effort) |
| Section 4.1: optional image | Not built (text only, as decided) | **Gap, planned** |
| Section 4.1 item 15: demo data can be **seeded and reset** | `scripts/seed-demo.mjs` seeds; there is no reset | **Gap** |
| Section 4.1 item 16: the complete flow works in a browser | No AI screens yet; nothing browser-tested | **Gap, planned** |
| Section 4.2 excludes **verifier PIN authentication** from the active demo; section 5.2 keeps "authentication and permissions" as deterministic code | `POST /api/assess/:id` (and `/api/reports`, the dashboard feed) require the existing `X-Verifier-Pin` header | **Open question for the team lead (below)** |
| Section 1: old claims (mobile, PWA, real-device offline) "must not appear in README claims" for the active demo | The README still opens as an offline-first SOS app | **Documentation follow-up** |

## Open question for the team lead: who may start an AI call?

Each assessment sends a report's text to a third-party model and costs money. If anyone could trigger it, a stranger on the
network could run up cost or probe the prompt. Today the existing PIN header guards it, plus a demo throttle (default 20
calls a minute) and a 3-attempt cap per report. Plan v4 excludes "verifier PIN authentication" from what the demo presents,
so the choice is yours:

1. **Keep the PIN as a quiet server-side guard** (recommended): the browser demo talks to the gateway through a small server-side
   call that holds a demo PIN from `.env.local`, so no PIN screen is ever shown and the key never reaches the browser.
2. **Trigger assessment automatically when a report is saved** (task AI-3b) and drop the public endpoint, so there is nothing
   for a stranger to call. The PIN-gated endpoint stays only for a manual re-run.
3. **Open the endpoint** with only the throttle. Simplest, but the weakest.

## What changes

| Old | New |
|---|---|
| Offline-first earthquake SOS PWA for one ward, shown as a laptop simulation at `/demo` | **AI-assisted incident triage** for a rescue coordinator, a web-only demonstration on the same gateway |
| Survivor PWA, offline queue, service worker, real-phone roadmap | Not the focus. Built code stays (`queue.ts`, `sync.ts`, map, router); no new offline/PWA/mobile work |
| T13 classifier (`{type, severity, landmark, confidence}`) and T18 triage | Replaced by the `IncidentAssessment` contract and tasks AI-1 to AI-9 in `docs/TASKS.md` |
| `/demo` phone frames with a simulated radio (T21, T22) | Not required for this direction |
| Verifier PIN flow | Stays as built for now (it guards the AI endpoint and the dashboard feed); see the open question above. No new PIN-acknowledgement work |

## Suggested edits to CLAUDE.md (still pending; the plan part is done by plan v4)

- First paragraph: describe the product as AI-assisted incident triage for human responders on a web dashboard, with the existing gateway API.
- Invariants **3, 6, 7, 8, 9 stay as they are**. Invariant 3 now reads naturally as "the report-saving path never depends on the AI". Invariant 6 is enforced by `applyConfidenceFloor()` in `src/lib/assessment.ts`. Add one invariant: **10. The AI only annotates stored reports. It never changes a report, its state, or its audit trail, and every assessment says human review is required.**
- Locked contracts: add "`IncidentAssessment` and `POST /api/assess/:id`" (below).
- Layout: add `src/lib/ai/` (provider boundary), `src/lib/assessment.ts`, `src/lib/assessments.ts`.

## Contract added (belongs in the locked-contracts section; plan v4 section 7 already holds the assessment schema)

`IncidentAssessment` (snake_case, all fields required): `incident_type` (`building_damage | road_blockage | fire | injury | possible_trapped_people | utility_damage | other | unclassified`), `priority` (`urgent | high | medium | low | unknown`), `confidence` (0..1), `evidence` (up to 8 strings of at most 200 characters; empty only when `unclassified`), `missing_information` (up to 8), `possible_related_report_ids` (up to 5, each must be the id of a real nearby report, never the report itself), `recommended_human_action` (one short sentence), `requires_human_review` (always `true`).

`POST /api/assess/:id` (header `X-Verifier-Pin`, body ignored): 200 `{report_id, report_version, status: "ok"|"unavailable", assessment, provider, model, prompt_version, failure_reason, attempts, cached, created_at, assessed_at}`; 400 bad id; 401; 404; 429 `{error: "rate_limited"}` (demo throttle); 503. With no provider configured the answer is 200 `status: "unavailable"`, `failure_reason: "not_configured"`, `provider: null`, the safe fallback, and nothing is stored.

Rules: an assessment below confidence 0.6 is stored as `unclassified` / `unknown`. Output containing certainty about safety, rescue, or trapped people is refused and replaced by the safe fallback. Reports are never merged, deleted or re-stated by the AI. Schema version 5 adds the `assessments` table (`docs/SCHEMA.md`).

## Not done by this direction change (on purpose)

No real model provider yet (Gemini first, then optional Groq); no image upload (the report contract has no image field and a 16 KB cap, so images need a separate bounded endpoint); no PIN limiter (D3, deferred); no automatic assessment on report creation yet (AI-3b).
