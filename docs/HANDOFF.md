# Backend handoff

Updated after each backend slice. Read this first if you are picking up backend work.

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
| 7 | **HTTP 400 is retried forever.** A permanently rejected report (for example a hazard whose edge the gateway's graph lacks) stays `saved`/amber and is re-sent every run. Severity medium. | **Not fixed: needs a decision** (below). Marked `it.todo` in `sync.test.ts`. |
| 8 | `offline-queue.ts` is a parallel queue (reviewer could not reproduce a live effect because nothing imports it). | **Open**, see above. |

## Unresolved decisions (team lead)

1. **Permanent rejection (finding 7).** Options: record a non-state flag (`rejected_at`, `rejected_reason`) on the stored report, stop re-sending it, and show it. That needs chip text (the five chips are locked) and a decision on whether a 400 on an SOS can ever be final. `state.ts` stays untouched either way.
2. ~~`offline-queue.ts`~~ **Decided and done, 3 Nov: deleted.**
3. **PIN-attempt limiter:** still not built (would add a 429 that could lock a verifier out during the demo).
4. Schema version 4 and polling an acknowledged SOS (docs/DECISIONS.md, 3 Nov).

## Remaining risks

- Error bodies and the outage log line carry no request id (pinned by tests); correlate with the `X-Request-Id` header.
- The GitHub Actions workflow has not been seen running on GitHub.
- Not verified: anything on a real phone, a real hotspot, network storage or power loss.

## Recommended next task

Resolve decision 1 (permanent rejection), because it is the one place a report can be silently stuck forever. Then T18's gateway half once the T13 classifier branch exists.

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
