import path from "node:path";
import Database from "better-sqlite3";
import { backfillTimeline } from "./review";

// One SQLite connection per process, opened lazily on the first request (never at import or
// build time). The path comes from DB_PATH; tests use ":memory:".
//
// State words stored here are the gateway words from plan section 4: received, acknowledged,
// confirmed, cleared. Routes map `received` to `gateway` only when calling transition().

// Bump when the schema changes. A database file from an older version is refused, never
// silently replaced or emptied (plan section 4, "Operations").
export const SCHEMA_VERSION = 6;

// The review timeline (version 6). Append-only: the database itself refuses UPDATE and DELETE. Written with `if not exists`
// so the 5 -> 6 migration can be repeated safely.
const TIMELINE = `
create table if not exists incident_events (
  id          integer primary key autoincrement,
  incident_id text not null references reports (id),
  type        text not null check (type in ('submitted', 'assessment_generated', 'assessment_unavailable', 'review_pending', 'human_reviewed', 'note_added', 'action_noted', 'closed')),
  actor       text not null check (length(actor) between 1 and 60),
  note        text check (note is null or length(note) <= 1000),
  created_at  text not null
);
create index if not exists incident_events_incident on incident_events (incident_id, id);
create trigger if not exists incident_events_no_update before update on incident_events
begin select raise(abort, 'incident_events is append-only'); end;
create trigger if not exists incident_events_no_delete before delete on incident_events
begin select raise(abort, 'incident_events is append-only'); end;
`;

// Accounts and sessions (plan v7, S1; ADR 0004). Additive and written with `if not exists`, so an existing version 6
// file gains them on open without a version change; S2 folds them into the fresh schema 7 (ADR 0005).
const ACCESS = `
create table if not exists users (
  id            text primary key,
  username      text not null unique check (length(username) between 3 and 40),
  role          text not null check (role in ('coordinator', 'field_responder')),
  organisation  text not null check (length(organisation) between 1 and 120),
  team          text check (team is null or length(team) between 1 and 120),
  password_hash text not null,
  disabled      integer not null default 0 check (disabled in (0, 1)),
  created_at    text not null,
  check ((role = 'field_responder') = (team is not null))
);
create table if not exists sessions (
  token_hash text primary key,
  user_id    text not null references users (id),
  created_at text not null,
  expires_at text not null
);
create index if not exists sessions_user on sessions (user_id);
`;

const SCHEMA = `
create table reports (
  id               text primary key,
  kind             text not null check (kind in ('sos', 'hazard')),
  device_id        text not null,
  created_at       text not null,
  lat              real not null,
  lon              real not null,
  accuracy_m       real not null,
  location_source  text not null check (location_source in ('gnss', 'manual')),
  people           text check (people is null or people in ('1', '2-5', '6+')),
  situation        text check (situation is null or situation in ('trapped', 'injured', 'fire', 'medical', 'other', 'unknown')),
  hazard_type      text check (hazard_type is null or hazard_type in ('blocked', 'flood', 'fire')),
  edge_id          text,
  note             text,
  name             text check (name is null or (length(name) between 1 and 240)),
  blood_group      text check (blood_group is null or blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown')),
  age              integer check (age is null or (age between 0 and 120)),
  lang             text not null check (lang in ('bn', 'en')),
  app_version      text not null,
  state            text not null default 'received' check (state in ('received', 'acknowledged', 'confirmed', 'cleared')),
  received_at      text not null,
  state_changed_at text,
  cleared_reason   text,
  locate_requested_at text,
  receipt          text not null,
  -- where the report is in human review (version 6); changed only through review.ts, in the same transaction as an event
  review_status    text not null default 'submitted' check (review_status in ('submitted', 'assessment_generated', 'review_pending', 'human_reviewed', 'action_noted', 'closed')),
  -- profile fields exist on an sos only (T16)
  check (kind = 'sos' or (name is null and blood_group is null and age is null)),
  -- an sos can only be received or acknowledged; a hazard can only be received, confirmed or cleared
  check (
    (kind = 'sos' and state in ('received', 'acknowledged')) or
    (kind = 'hazard' and state in ('received', 'confirmed', 'cleared'))
  )
);
create index reports_received_at on reports (received_at);
create index reports_hazard_edge on reports (edge_id, state) where kind = 'hazard';

-- One row per insert or state change, written in the same transaction as the change itself.
-- from_state is empty for the first row of a report. The gateway never updates or deletes these rows.
create table report_events (
  id         integer primary key autoincrement,
  report_id  text not null references reports (id),
  event      text not null check (event in ('gateway_receipt', 'acknowledge', 'confirm', 'clear', 'locate')),
  from_state text check (from_state is null or from_state in ('received', 'acknowledged', 'confirmed', 'cleared')),
  to_state   text not null check (to_state in ('received', 'acknowledged', 'confirmed', 'cleared')),
  at         text not null,
  reason     text
);
create index report_events_report on report_events (report_id, id);

-- AI assessments (version 5). One row per report version, stored BESIDE the report and never inside it: the raw
-- report is immutable, an assessment is a suggestion with its own provenance. status 'unavailable' rows hold the safe
-- fallback and a failure code; they are replaced when a later attempt succeeds. requires_human_review is always 1.
create table assessments (
  report_id                    text    not null references reports (id),
  report_version               integer not null default 1,
  status                       text    not null check (status in ('ok', 'unavailable')),
  incident_type                text    not null check (incident_type in ('building_damage', 'road_blockage', 'fire', 'injury', 'possible_trapped_people', 'utility_damage', 'other', 'unclassified')),
  priority                     text    not null check (priority in ('urgent', 'high', 'medium', 'low', 'unknown')),
  confidence                   real    not null check (confidence between 0 and 1),
  evidence                     text    not null,
  missing_information          text    not null,
  possible_related_report_ids  text    not null,
  recommended_human_action     text    not null,
  requires_human_review        integer not null check (requires_human_review = 1),
  provider                     text    not null,
  model                        text    not null,
  prompt_version               text    not null,
  failure_reason               text,
  attempts_total               integer not null check (attempts_total >= 1),
  latency_ms                   integer not null,
  created_at                   text    not null,
  assessed_at                  text    not null,
  primary key (report_id, report_version),
  check (status = 'ok' or failure_reason is not null)
);
` + TIMELINE + ACCESS;

export class DbError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DbError";
  }
}

type Holder = typeof globalThis & { __quakeshieldDb?: { path: string; db: Database.Database } };
const holder = globalThis as Holder;

// DB_PATH as an absolute path (relative paths resolve against the directory the server started in).
export function resolveDbPath(): string {
  const raw = process.env.DB_PATH || "gateway.db";
  return raw === ":memory:" ? raw : path.resolve(raw);
}

// A file database must really be in WAL mode; some filesystems silently refuse it.
export function checkJournalMode(mode: unknown, dbPath: string): void {
  if (dbPath === ":memory:") return;
  if (mode !== "wal") {
    throw new DbError("QS_NO_WAL", `journal_mode is ${String(mode)}, not wal; this filesystem cannot run the gateway database`);
  }
}

// Read-only: decides what to do with the file before anything writes to it (R5). A file from another
// schema version is refused here, so not even the journal mode in its header is changed.
function schemaPlan(db: Database.Database): "ok" | "create" | "migrate" {
  const version = db.pragma("user_version", { simple: true }) as number;
  if (version === SCHEMA_VERSION) return "ok";
  if (version === 5) return "migrate"; // the only upgrade the gateway performs; every other version is refused
  const hasReports = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'reports'").get();
  if (version === 0 && !hasReports) return "create";
  throw new DbError(
    "QS_OLD_SCHEMA",
    `database schema version ${version} does not match ${SCHEMA_VERSION}; move the file aside (only 5 -> 6 is upgraded in place; move any other file aside)`,
  );
}

function createSchema(db: Database.Database): void {
  db.exec("begin");
  try {
    db.exec(SCHEMA);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    throw err;
  }
}

// 5 -> 6, one transaction, safe to repeat: adds reports.review_status and the timeline, then builds the timeline of the
// reports that already exist. If anything fails the file is left exactly as a working version 5 file.
function migrate5to6(db: Database.Database): void {
  db.exec("begin");
  try {
    const has = db.prepare("select 1 from pragma_table_info('reports') where name = 'review_status'").get();
    if (!has) {
      db.exec("alter table reports add column review_status text not null default 'submitted' check (review_status in ('submitted', 'assessment_generated', 'review_pending', 'human_reviewed', 'action_noted', 'closed'))");
    }
    db.exec(TIMELINE);
    backfillTimeline(db);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
    db.exec("commit");
  } catch (err) {
    db.exec("rollback");
    throw err;
  }
}

export function getDb(): Database.Database {
  const dbPath = resolveDbPath();
  const open = holder.__quakeshieldDb;
  if (open && open.path === dbPath) return open.db;
  closeDb();

  let db: Database.Database;
  try {
    db = new Database(dbPath);
  } catch (err) {
    // better-sqlite3 reports a missing directory as a plain TypeError with no code. Give it one,
    // so the 503 log line says something an operator can act on.
    if (typeof (err as { code?: unknown }).code === "string") throw err;
    throw new DbError("QS_DB_OPEN", "cannot open the database file");
  }
  try {
    const plan = schemaPlan(db); // before any pragma that writes
    checkJournalMode(db.pragma("journal_mode = WAL", { simple: true }), dbPath);
    // A receipt is a promise the report is on disk; power loss is the expected failure here.
    db.pragma("synchronous = FULL");
    db.pragma("busy_timeout = 5000");
    db.pragma("foreign_keys = ON");
    if (plan === "create") createSchema(db);
    if (plan === "migrate") migrate5to6(db);
    db.exec(ACCESS); // idempotent; see ACCESS above
  } catch (err) {
    db.close();
    throw err;
  }
  holder.__quakeshieldDb = { path: dbPath, db };
  if (dbPath !== ":memory:") console.log(`[quakeshield] database: ${dbPath} (WAL)`);
  return db;
}

export function closeDb(): void {
  const open = holder.__quakeshieldDb;
  holder.__quakeshieldDb = undefined;
  if (open && open.db.open) open.db.close();
}
