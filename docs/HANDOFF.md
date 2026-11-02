# Backend handoff

Updated after each backend slice. Read this first if you are picking up backend work.

## State on 3 Nov 2026

- `npm run check` passes (type check, lint, vitest, production build, `scripts/check-sw.mjs`).
- Nothing here is accepted by the team lead; acceptance is theirs alone.

## What exists

| Area | Where | Notes |
|---|---|---|
| Gateway API | `src/app/api/*/route.ts` | report, status/:id, hazards, reports (PIN), verify/:id (PIN), alert/:id (PIN), health, ready. Contract: plan section 4. |
| Request ids | `src/middleware.ts` | `X-Request-Id` on every `/api` request and response. Not in error bodies (existing tests pin them exactly). |
| Health | `/api/health` (liveness, no DB), `/api/ready` (DB opens, answers, current schema) | |
| State machine | `src/lib/state.ts` | Locked. Routes and `queue.ts` call `transition()`. |
| Database | `src/lib/db.ts`, `src/lib/reports.ts` | See `docs/SCHEMA.md`. |
| Phone store | `src/lib/queue.ts` | IndexedDB, one database per `?phone=` name. |
| Sync | `src/lib/sync.ts` | `gatewayFetch()` seam, single-flight, 5 s per call, loop timing. |
| Routing | `src/lib/graph.ts`, `src/lib/router.ts`, `npm run graph` | |
| Seed | `scripts/seed-demo.mjs` | Deterministic; notes start `SIMULATED: `. |

## Idempotency

The report `id` (a client UUID) is the idempotency key. A repeat POST returns the stored receipt byte-for-byte whatever the new body says; verify and alert repeats change nothing. Covered by `src/app/api/concurrency.test.ts` (25 concurrent identical POSTs, same id with different bodies, restart then retry, two connections to one file).

## Decisions taken with the team lead (3 Nov)

- Wire format stays as locked in plan section 4 (snake_case, `{error, reason}`). A camelCase / new error envelope rewrite was offered and declined; hardening is additive only.
- Rate limiting of PIN attempts was **not** built: it would add a new 429 behaviour that could lock a verifier out during the demo. A limiter should be added only on the team lead's say-so.
- No migration runner: the plan's rule is "refuse an old file, move it aside".

## Known gaps

- Error bodies carry no request id; the 503 log line is a fixed string pinned by tests, so it carries none either. Correlate through the `X-Request-Id` header.
- No structured (JSON) logging; three `console` lines exist and tests pin their text.
- R7 (distinct code for programming bugs vs outages) and R12 (strictness of `edge_id`) in `docs/TASKS.md` are open.
- Not verified: behaviour with a second OS process truly racing (tests use two connections in one process), and anything on a real phone or hotspot.

## Safe next backend tasks

1. R12 once the team lead decides how strict `edge_id` is (the `min-max-key` shape is now checkable against `public/graph.json`).
2. T18 gateway half once the T13 classifier branch exists.
3. A PIN-attempt limiter, if approved.
