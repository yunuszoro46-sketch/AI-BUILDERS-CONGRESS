# Decisions

Team lead decisions that change a locked contract, a task's Done-when, or the dependency list. One entry per decision, newest first. The plan (`MASTER-PLAN-v3.md`) and `TASKS.md` are updated in the same commit; this file says who decided and why.

Earlier decisions (state names and events for T02, the Bangla chip text, the receipt shape and state words for T03, the audit-fix batches) were recorded inline in plan section 4 before this file existed.

## 2026-11-02 — check-sw.mjs must be re-verified on every serwist upgrade

- **Decision:** `scripts/check-sw.mjs` depends on serwist's built output; re-verify it by deleting the `/api` matcher and confirming the check fails whenever serwist is upgraded.
- **Why:** the script identifies the minified handler class by its behaviour (fetches, never touches a cache) and the precache manifest by its quoting style. A new serwist version could change either and make the check pass for the wrong reason.
- **Decided by:** team lead, after review fix 2.

## 2026-11-02 — Dependencies added in T01 are approved

- **Decision:** keep `@types/better-sqlite3` (dev) and the `@types/node` bump from `^20` to `^22` (dev). Both were added in T01 (`7ebfad1`) without the ask that CLAUDE.md requires.
- **Why:** `@types/better-sqlite3` gives `src/lib/db.ts` its types. `@types/node ^22` matches Node 22.23 on the dev machine and is required by vitest 5, which refuses to install against `^20`.
- **Decided by:** team lead, after the T03 review (finding 13).

## 2026-11-02 — T02 Done-when amended to 11 illegal pairs plus unknown inputs

- **Decision:** keep `clear` legal from `gateway` as well as `confirmed` (approved earlier for per-edge Clear, audit fix F-1). `TASKS.md` T02 now reads "every illegal state/event pair (11) plus unknown runtime inputs" instead of "at least 12 illegal transitions". The test comment in `src/lib/state.test.ts` matches.
- **Why:** with `gateway + clear` legal there are exactly 11 illegal pairs, so the old wording could not be met by the transition table alone. Reverting would stop a verifier from dismissing an unconfirmed hazard and break per-edge Clear.
- **Decided by:** team lead, after the T03 review (finding 3).
