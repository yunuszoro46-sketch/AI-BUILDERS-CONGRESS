# Backend handoff

> **Historical (4 Nov 2026).** Kept as a record; it does not describe the current system. Current direction: plan v7 in `docs/MASTER-PLAN-v3.md` and `docs/SPEC.md`.

Updated after each backend slice. Read this first if you are picking up backend work.

## Latest: AI triage slice 1 (contract, provider boundary, assess endpoint), 3 Nov 2026

**Direction.** The team lead chose AI-first web triage and wrote Master Plan v4 at the top of `docs/MASTER-PLAN-v3.md` (it wins over older text). `CLAUDE.md` is not yet edited. **Plan v4 reconciliation** is in `docs/AMENDMENT-AI-TRIAGE.md`: the assessment contract matches section 7 field for field. Gaps against section 4.1: optional images (planned), demo-data reset (missing), browser flow (no screens). One open question: plan v4 excludes verifier PIN authentication from the demo, yet `POST /api/assess/:id` and `/api/reports` require the PIN header; the options are in the amendment. The README still opens as the older offline-first SOS app and needs a rewrite to match plan v4.

**Files added:** `src/lib/assessment.ts` (contract, validator, safe fallback, confidence floor, unsafe-claim screen), `src/lib/ai/provider.ts` (interface, `runAssessment`, `buildPrompt`), `src/lib/ai/mock.ts`, `src/lib/ai/index.ts` (`getProvider`), `src/lib/assessments.ts` (service, storage, throttle), `src/app/api/assess/[id]/route.ts`; tests beside each. **Changed:** `src/lib/db.ts` (schema version 5, `assessments` table), `.env.example` (`AI_PROVIDER=off`), `alert.test.ts` and `env-example.test.ts` (version assertion became a column check; new env line). Not touched: `state.ts`, `report`/`status`/`verify`/`alert` routes, `queue.ts`, `sync.ts`.

**What is real and what is not**

| | Status |
|---|---|
| Contract, validator, safe fallback, unsafe-claim screen | Built, 86 unit tests, 9 deliberate breakages each caught |
| Provider boundary (timeout, bounded retries, prompt, off-by-default config) | Built, 48 tests, 12 breakages caught |
| Deterministic mock provider (keyword rules, English and Bangla) | Built. **It is not an AI.** It exists so demos and tests repeat |
| Storage and `POST /api/assess/:id` | Built, 45 tests, 10 breakages caught; exercised over real HTTP on the production build with the mock |
| **Real model (Gemini, Groq)** | **Not built, not tested.** No key was used, no network call was made |
| Images | Not built (text only, as decided) |
| Screens (`/report`, `/incidents`, `/map`, `/briefing`) and browser verification | **Not built, not browser-tested** |
| Automatic assessment when a report arrives | Not built (AI-3b) |

**Contract (also in the amendment).** `POST /api/assess/:id`, header `X-Verifier-Pin`, body ignored, PIN checked before the id. 200 `{report_id, report_version, status: "ok"|"unavailable", assessment, provider, model, prompt_version, failure_reason, attempts, cached, created_at, assessed_at}`; 400 bad id; 401; 404; 429 `rate_limited`; 503. `AI_PROVIDER=off` (the default) gives 200 `unavailable` / `not_configured` with the safe fallback and stores nothing. A good assessment is made once per report version and then served from the database; an `unavailable` one is retried on a later call, at most 3 provider attempts in all, at most `AI_MAX_PER_MINUTE` (default 20) real calls a minute, and simultaneous requests for one report share one call (within one process).

**Safety rules enforced in code.** Output with certainty about safety, rescue or trapped people is refused (English and Bangla patterns; a best-effort screen, not a proof) and replaced by the fallback; invented or self-referencing related report ids are refused; confidence under 0.6 is stored as `unclassified`/`unknown`; `requires_human_review` is always true (also a database CHECK); the prompt is built from an allow-list (no device id, name, blood group or age), rounds the location, caps text and neighbours, and passes the report text as a JSON string with an "untrusted data" instruction; provider errors never reach the client or logs beyond a stable code.

**Verified.** Focused: `assessment.test.ts` 86, `ai/provider.test.ts` 48, `assessments.test.ts` 29, `assess.test.ts` 15. Real HTTP run on `npm run build && npm start`: first assessment, cached repeat, 401/401/400/404, injection text produces no unsafe phrase in any response, the throttle gave 429 after 3 calls, GET gives 405, the page source contains no key words, `AI_PROVIDER=off` stores nothing, `/api/ready` reports schema version 5. A bug found in that run (mock evidence started mid-word in Bangla) was fixed with a test that failed first.

**Known limits.** The single-flight rule and the throttle are per process. Only text is assessed (the report note is at most 140 characters under the locked contract). The unsafe-claim screen is pattern-based. The mock's keyword rules are crude on purpose. No dashboard data endpoint yet (`GET /api/assessments`, AI-5). A teammate with an older `gateway.db` must move it aside.

**Next smallest tasks.** AI-9: one real provider (Gemini, key in `.env.local` only) behind the same interface, with one live call recorded in `docs/test-log.md`; AI-3b: assess on report creation with `after()`; AI-5: `GET /api/assessments` (PIN) then the incident cards; screens for `/report`.

## Earlier: permanent rejection (D1), 3 Nov 2026

**Files changed:** `src/lib/queue.ts`, `src/lib/sync.ts`, `src/lib/queue.test.ts`, `src/lib/sync.test.ts`, plus docs (`DECISIONS.md`, `TASKS.md`, this file, `README.md`). Not touched: `src/lib/state.ts`, every route under `src/app/api`, `validate.ts`, `reports.ts`, the database.

**Canonical queue.** `src/lib/queue.ts` is the only phone store and `src/lib/sync.ts` the only sync. `src/lib/offline-queue.ts` was deleted in `4d9e2ed` (team lead, D2); a repository-wide search finds no import or reference to it, and `queue.ts` is the only module that opens IndexedDB.

**Permanent-rejection contract (D1).**
- `delivery_status` is `pending | at_gateway | requires_review`. It is **derived** by `deliveryStatus(report)` and never stored: any state past `saved` is `at_gateway`; a `saved` report with a `rejection` record is `requires_review`; otherwise `pending`. ("at_gateway" rather than "sent", because invariant 7 bans "sent" in anything a screen might print.)
- The five report states and `state.ts` are unchanged. A rejected report stays `saved`, keeps its id and its payload byte for byte.
- Stored on the report (phone only, never sent): `rejection: { rejected_at, http_status: 400 | 422, error, reason }` (`error` and `reason` cut to 200 code points; a non-string `reason` is stored as null) and `past_rejections: [...{ ..., retried_at }]` after an explicit retry.
- Terminal only if the gateway answers **400 or 422 with its own error body** (`{error: string, ...}`). A 400 page from a captive portal, or a body without `error`, is not a rejection.
- `queue.listPending()` (saved and not awaiting review) is what automatic sync sends; `list()` and `listSaved()` still show rejected reports, so nothing is hidden or deleted.
- `queue.markRequiresReview(id, rejection)` refuses a report that is no longer `saved` (the server is authoritative once it has a report).
- `queue.retryAfterReview(id, at)` is the only way back: it clears `rejection`, appends it to `past_rejections`, and the next automatic run sends the identical POST. Nothing in the app calls it yet (no Retry button).

**Retry matrix** (what one automatic `sync()` run does with a report POST answer)

| Answer | Report afterwards | Counts toward "stop this run after 2 failures" | Sent again automatically |
|---|---|---|---|
| 200 gateway receipt for this id | `gateway` (`at_gateway`) | no (resets) | no, done |
| 400 or 422 with `{error}` | `saved`, `requires_review` | no | **no**, only after `retryAfterReview` |
| 400 without the gateway's body (captive portal) | `saved`, `pending` | no | yes, next run |
| 401, 404, 405, 409, 413, 429 | `saved`, `pending` | no | yes, next run |
| 500, 502, 503 | `saved`, `pending` | **yes** | yes, next run |
| timeout (5 s) or no answer | `saved`, `pending` | **yes** | yes, next run |

A run stops after two failures in a row, so a sick gateway gets at most two POSTs per run; runs repeat every 5 s while the gateway answers and every 30 s otherwise.

**Tests and exact results (final code)**

| Command | Result |
|---|---|
| `npx vitest run src/lib/sync.test.ts src/lib/queue.test.ts` | 2 files, 82 passed, exit 0 |
| `npx tsc --noEmit` | exit 0 |
| `npm run lint` | exit 0, no warnings |
| `npm test` | 41 files, 735 passed, exit 0 (the D1 `it.todo` is now real tests) |
| `npm run build` | compiled; `[check-sw] ok: ... 32 precache entries, none under /api or /map`; exit 0 |
| `npx vitest run src/app/api/two-process.test.ts` | 8 passed, exit 0 |
| `npm run check` | exit 0 |

New tests: 26 in `sync.test.ts` and `queue.test.ts` (400 and 422 become requires_review; excluded from the next run, one POST in five runs; one rejection does not block others; 500/502/503, other 4xx, network failure and timeout stay pending; captive-portal 400 is not terminal; rejected SOS still listed after reopening; explicit retry sends the same id and identical bytes and keeps the old rejection; bookkeeping never on the wire; long or odd reason stored safely; server-authoritative refusal; derived status). Breakage checks: 9 tried (5xx made terminal, rejected re-sent, any 400 body accepted, 422 retryable, history dropped, rejection after the gateway has it, reason uncapped, status ignoring state, other 4xx terminal); each turned a test red, the first only after the other-4xx test was added.

**Two-axis review** (Standards and Spec, separate reviewers): no locked contract or invariant broken, no second queue. Fixed from Standards: `sent` renamed `at_gateway`; module headers updated; duplicated clipping and redundant checks removed; test helpers and names cleaned. Open from Spec: (1) nothing on screen shows `requires_review` yet, so to a person a rejected SOS still looks like an amber saved one, which needs label text (locked strings, team lead) and a screen (UI team); (2) no Retry button calls `retryAfterReview`; (3) a gateway 400 whose body cannot be parsed is treated as non-terminal and retried each run (the locked contract says a 400 always carries `{error, reason}`, so this is low risk).

**CI.** GitHub Actions runs `npm run check` on every push to `main`. The three runs before this change (`f3fdf28` and the two before it) passed.

**Real-device limits.** Only tested with `fake-indexeddb` in Node: not on a real phone, not across a real browser refresh, not with a real hotspot.

## State on 3 Nov 2026 (reliability sprint)

`npm run check` exit 0: type check clean; lint 0 errors, 0 warnings (the two old warnings were in `src/lib/offline-queue.ts`, deleted in `4d9e2ed`); 41 test files, **709 passed, 1 todo**; production build; `check-sw` "32 precache entries, none under /api or /map". Nothing here is accepted by the team lead.

### Completed in the sprint

| Item | Result | Commits |
|---|---|---|
| **R12** strict `edge_id` | Hazard `edge_id` is trimmed, must be `min-max-key` (positive integers without leading zeros, smaller node id first, key `0` or 1-3 digits, 64 characters at most) **and exist in `public/graph.json`**. Reversed, blank, malformed, unknown ids: 400 `invalid_report`, reason starts `edge_id:`, nothing stored. Graph unreadable: 503, fail closed. A repeat POST of a stored report still returns its original receipt. The graph file is re-read when its mtime or size changes. `/api/ready` also needs the graph. | 77ad639, e5010e3 |
| **R4, R5, R6, R8, R9, R10, R11, R13** | Fixed earlier in 3db1f64. This sprint re-verified each and added what was missing: unknown clear target is 404 with no event written (R4), tie on `received_at` is decided by row order every time (R6), PIN-before-id matrix on verify and alert (R9). R5/R10/R11 were already covered (WAL header untouched on refusal, `synchronous` is 2, `DB_PATH` absolute). | 3db1f64, ac6e1f7 |
| **R7** defects vs outages | `unavailable()` still answers the locked `503 {"error":"unavailable"}`. Internally an error is an *outage* (`QS_*`, environmental SQLite codes BUSY/LOCKED/IOERR/FULL/CANTOPEN/READONLY/CORRUPT/NOTADB/..., Node `E*` codes) or a *defect* (everything else, including SQLITE_ERROR/CONSTRAINT/MISUSE = our own SQL is wrong). Outage log line unchanged; defect log line is `[quakeshield] <route> 503 DEFECT <ClassName> #<n>`; `errorCounts()` gives the totals. Only route and class/code are logged. | 309e661 |
| **Two-process SQLite test** | `src/app/api/two-process.test.ts` runs the real route handlers in separate Node processes on one database file. | 7a5938b |
| **Adversarial review** | Four reviewers, 9 findings, 7 reproduced, 5 fixed (below), 2 left as decisions. | see below |

### Concurrency behaviour (verified by `two-process.test.ts`, about 10 s, 5 runs in a row passed)

- 30 identical POSTs from two processes: one row, one event, one receipt (byte-identical).
- Same id, different bodies from each process: one receipt, and the stored row is wholly one variant.
- 40 different reports from two processes: none lost or doubled.
- Verifier actions from both processes on one hazard: ends `cleared`, continuous event chain, one `clear` event, never 500.
- A write lock held 0.7 s is waited out (200); held past `busy_timeout` (5 s) the answer is 503 `unavailable`, logged `SQLITE_BUSY` (outage), nothing stored, and the identical retry then succeeds.
- Process killed with SIGKILL after 15+ completed requests: `integrity_check` ok, `foreign_key_check` empty, no report without its receipt event, no event without a report; a new process repeats every finished receipt byte for byte.
- Restart after contention: schema accepted, WAL on, `/api/ready` 200.
- Proof the test bites: with `saveReport` using a deferred instead of `immediate` transaction, the older in-process tests still pass (80/80) but five two-process tests fail. Breakages tried: deferred transaction, `busy_timeout = 0`, no receipt event, overwrite instead of keep.
- **Limits.** Local disk only; not tested on network storage, after power loss, or with more than two processes. Production is one `next start` process, so this is margin, not a requirement. Child processes run TypeScript through `--experimental-transform-types` and a resolve hook in `src/lib/__fixtures__/` (no dependency added).

### Contracts

- **Preserved:** snake_case fields, `{error, reason}` bodies, receipt byte-stability, all status codes, `X-Request-Id`, `/api/health` is database-free, `/api/ready` strict, the pinned 503 log text for outages, PIN before id.
- **Changed (documented in plan section 4):** a hazard's `edge_id` is now validated as above (R12). Tests that posted invented edge ids now use real ones from `src/lib/__fixtures__/edges.ts`; `validate.caps.test.ts` changed from "any string up to 64 characters" to the new shape (stricter, not weaker). `/api/ready` also needs the graph.
- **New optional env:** `GRAPH_PATH` (absolute path to the graph; default `public/graph.json` under the working directory).

### Database behaviour

Schema version 4 (see `docs/SCHEMA.md`); an old file is refused before any write; WAL, `synchronous = FULL`, `foreign_keys = ON`, `busy_timeout = 5000`. No schema change in this sprint.

## T06 / T07 readiness review

Verified against the code and tests, not assumed:

- One queue abstraction: `src/lib/queue.ts`. One gateway seam: `gatewayFetch()` in `src/lib/sync.ts`. Both are the only consumers of their concerns (checked with grep: nothing else imports a queue).
- Record shape is explicit (`StoredReport`); ids are stable and survive reopen; the report id is the idempotency key; states are the `state.ts` states and change only through `transition()`; one sync at a time; 5 s per call; a run stops after two consecutive failures (a missing answer or a 5xx); a non-gateway or malformed answer never becomes `gateway`; receipts are byte-stable on the server; the phone is not authoritative (status polling can only advance a state).
- **Retries.** Bounded per run (at most two failed calls, about 10 s). Unbounded over time on purpose: an SOS must keep trying at 5 s / 30 s.
- **Unverified:** IndexedDB survival across a real browser refresh or phone restart (tests use `fake-indexeddb` reopen only); behaviour on a real phone or hotspot.

### Parallel abstraction found, now removed

`src/lib/offline-queue.ts` (teammate PR #1) was a second queue with its own state names that marked a report received on any HTTP 200. Nothing imported it. The team lead decided on 3 Nov to delete it; it is gone (commit `4d9e2ed`, `docs/DECISIONS.md`) and still in git history (`16a2fc9`). `queue.ts` is the only phone store. After the deletion `npm run check` was exit 0, 41 files, 709 passed, 1 todo, no lint warnings.

## Adversarial review: verified findings and what happened

| # | Finding | Status |
|---|---|---|
| 1 | Graph cache keyed on path only: a rebuilt `graph.json` was ignored until restart (valid new edges refused with 400; removed edges still accepted). Reproduced twice. | **Fixed** (mtime + size key; unreadable file fails closed). Test + mutation. |
| 2 | `validateReport` accepted `001-2-0`, `1-2-000`, `0-5-0` (not canonical). | **Fixed** (regex). |
| 3 | SQLITE_ERROR (our own bad SQL) was classified as an outage, so R7 could mistake a bug for an outage. | **Fixed** (allowlist of environmental SQLite codes). |
| 4 | Tests did not prove why a 503 happened. | **Fixed** (log line and counters asserted for the graph case; `SQLITE_BUSY` asserted for the lock case). Reviewer verdict was "not reproduced", fixed anyway because it was cheap. |
| 5 | Edge-id tests leaked temp dirs when an assertion failed; hostile-error test asserted no log content. | **Fixed.** |
| 6 | HTTP 5xx was not counted as a failure, so a sick gateway got every queued report POSTed on every run. | **Fixed** (a 5xx counts toward the two-failure stop). |
| 7 | **HTTP 400 was retried forever.** A permanently rejected report (for example a hazard whose edge the gateway's graph lacks) stays `saved`/amber and is re-sent every run. Severity medium. | **Fixed (D1)**: 400/422 with the gateway's body becomes requires_review. |
| 8 | `offline-queue.ts` is a parallel queue (reviewer could not reproduce a live effect because nothing imports it). | **Open**, see above. |

## Unresolved decisions (team lead)

1. ~~Permanent rejection (finding 7)~~ **Decided (D1) and built, 3 Nov**, see "Latest" above. Still open: label text and a screen for it.
2. ~~`offline-queue.ts`~~ **Decided and done, 3 Nov: deleted.**
3. **PIN-attempt limiter:** deferred by the team lead until after the demo (D3).
4. ~~Schema version 4 and polling an acknowledged SOS~~ **Confirmed (D4).**

## Remaining risks

- Error bodies and the outage log line carry no request id (pinned by tests); correlate with the `X-Request-Id` header.
- The GitHub Actions workflow has not been seen running on GitHub.
- Not verified: anything on a real phone, a real hotspot, network storage or power loss.

## Recommended next task

The UI team's T06 screens (`/sos`, `/mine`) including how a `requires_review` report looks and a Retry button, after the team lead supplies the label text. T18 waits for T13's classifier contract (D5).

## What exists (reference)

| Area | Where |
|---|---|
| Gateway API | `src/app/api/*/route.ts`: report, status/:id, hazards, reports (PIN), verify/:id (PIN), alert/:id (PIN), health, ready |
| Request ids | `src/middleware.ts` |
| State machine | `src/lib/state.ts` (locked) |
| Database | `src/lib/db.ts`, `src/lib/reports.ts`, `docs/SCHEMA.md` |
| Edge check | `src/lib/validate.ts` (shape), `src/lib/graph-edges.ts` (membership) |
| Phone store / sync | `src/lib/queue.ts`, `src/lib/sync.ts` |
| Routing | `src/lib/graph.ts`, `src/lib/router.ts`, `npm run graph` |
| Seed | `scripts/seed-demo.mjs` |
