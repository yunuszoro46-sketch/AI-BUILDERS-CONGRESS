# Amendment draft (NOT APPLIED — needs your approval)

> **Historical (4 Nov 2026).** Kept as a record; it does not describe the current system. Current direction: plan v7 in `docs/MASTER-PLAN-v3.md` and `docs/SPEC.md`.

Nothing in `MASTER-PLAN-v3.md` or `TASKS.md` has been changed. If you approve, I apply these edits to the plan first, then follow them in code.

## A1. Concurrency target: 100 users at once

**Proposed plan §6 row (new test T15):** 100 simulated phones each POST a unique report, then poll `/api/hazards` and `/api/status/:id` at the normal sync cadence for 2 minutes against `npm start` on the chosen gateway device.
**Pass threshold (proposed, for you to set):** 0 lost, 0 duplicated, 0 responses of 5xx, p95 latency < 2 s.

**Design notes this implies (no new features):**
- SQLite WAL, one `better-sqlite3` connection per process, short synchronous transactions. A ward-sized write load is far below SQLite's limits.
- The receipt is committed before the response is sent.
- `/api/hazards` and `/api/reports` are cheap indexed reads; `/api/hazards` is `no-store`.
- Sync cost per phone: one POST per `saved` report, one status GET per `gateway` report, one hazards GET. This is the realistic bottleneck on a hotspot.

**Caveat to record on the limitations slide:** a phone hotspot usually caps connected Wi-Fi clients (often 8–10). The 100-user test measures the server, not the radio. 100 real phones on one Android hotspot is not expected to work; a laptop with a proper access point or a travel router (spike S2 option c) is the realistic path.

**Proposed TASKS entry:** `T14b Load test` — script `scripts/load.mjs` (no new dependency, Node fetch) that drives the T15 scenario. Done when it prints the measured numbers into `docs/test-log.md`.

## A2. Build documentation

**Proposed:** `docs/BUILD-LOG.md`, one dated entry per task: what was done, decisions made and why, commands run, test output summary, open questions. I append to it after each task, in the same commit.

## A3. Fallbacks (already in the plan, listed so they are documented in one place)

| Failure | Fallback | Where specified |
|---|---|---|
| No GPS fix | last fix, then manual pin; SOS still saves | §3 item 4 |
| No gateway | SOS stays `saved` (amber); nothing claims sent | invariants 1, 2 |
| Classifier key missing/timeout/low confidence | keyword fallback, else `"unclassified"` | invariant 6, T11 |
| PMTiles cache fails | GeoJSON layers | B4 |
| Malformed report in queue | others still sync; malformed marked on phone | T13 |
| Gateway dies mid-sync | idempotent retry, same id | invariant 4, T5 |
| Gateway device fails | spare gateway at the same static IP | B13 (same-IP is my addition) |

Decision for you: the "same static IP for the spare gateway" point is new. Phones are tied to the gateway's origin, so a spare on a different IP cannot be reached by an already-installed app.
