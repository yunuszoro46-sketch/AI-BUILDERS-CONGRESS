# Gateway database schema

SQLite, one file at `DB_PATH` (absolute), WAL mode, `synchronous = FULL`, `foreign_keys = ON`, `busy_timeout = 5000`.
`PRAGMA user_version` holds the schema version. The code lives in `src/lib/db.ts` (`SCHEMA_VERSION`, `SCHEMA`).

## Version history

| Version | Added | Task |
|---|---|---|
| 1 | `reports` (id, kind, device_id, created_at, lat, lon, accuracy_m, location_source, people, situation, hazard_type, edge_id, note, lang, app_version, state, received_at, state_changed_at, cleared_reason, receipt) | T03 |
| 2 | `report_events` (id, report_id, event, from_state, to_state, at, reason); CHECK on (kind, state); foreign keys on | T03 audit |
| 3 | `reports.name`, `blood_group`, `age` (SOS only; CHECK that a hazard row cannot hold them) | T16 |
| 4 | `reports.locate_requested_at`; `report_events.event` accepts `locate` | T17 |
| 5 | `assessments` table: one AI assessment per (report, report version), beside the report, never inside it. CHECKs on incident type, priority, confidence 0..1, `requires_human_review = 1`, and a failure code on every `unavailable` row. Foreign key to `reports` | AI triage 3 |

## Rules (plan section 4, "Operations")

- A file whose `user_version` is not the current one is refused with `QS_OLD_SCHEMA` **before any write**, so its header and journal mode are untouched. There is no migration before the first accepted release.
- An empty file is created at the current version in one transaction.
- Every state change, receipt and locate request writes its `report_events` row in the same transaction.

## Recovery when a file is refused

1. Stop the gateway.
2. Move the file aside: `mv gateway.db gateway.db.v<N>.bak` (keep it; it is the only copy of those reports).
3. Start the gateway; it creates a fresh database. Phones re-send their `saved` reports and `sync()` repairs the rest, because a phone keeps every report it has not seen a receipt for.

## Retention

There is no idempotency table: the report `id` is the idempotency key and the receipt is stored with the report. Rows and events are never deleted by the gateway (the 30-day deletion job is a FINAL-phase item in the plan).

## Adding a version

Bump `SCHEMA_VERSION`, change `SCHEMA`, add a test in `src/app/api/` that a fresh database has the new column and that the previous version is refused, update this table and plan section 4. Any breaking change needs the team lead's approval first.

## Version 6 (3 Nov 2026): review status and the incident timeline

- `reports.review_status` (`submitted | assessment_generated | review_pending | human_reviewed | action_noted | closed`, default `submitted`), changed only by `src/lib/review.ts`, in the same transaction as an event. It is separate from `reports.state`, which `state.ts` still owns.
- `incident_events` (`id, incident_id, type, actor, note, created_at`), append-only: triggers make the database refuse UPDATE and DELETE. Types: `submitted, assessment_generated, assessment_unavailable, review_pending, human_reviewed, note_added, action_noted, closed`.
- **The only in-place upgrade is 5 -> 6** (`migrate5to6` in `db.ts`): one transaction, safe to repeat, builds the timeline of existing reports from what is stored (real times, marked "backfilled by the schema 6 migration"), and leaves the file a working version 5 file if anything fails. Every other version is still refused untouched. See `docs/DECISIONS.md`.
