import path from "node:path";
import Database from "better-sqlite3";

// One SQLite connection per process, opened lazily on the first request (never at import or
// build time). The path comes from DB_PATH; tests use ":memory:".
//
// State words stored here are the gateway words from plan section 4: received, acknowledged,
// confirmed, cleared. Routes map `received` to `gateway` only when calling transition().

// Bump when the schema changes. A database file from an older version is refused, never
// silently replaced or emptied (plan section 4, "Operations").
export const SCHEMA_VERSION = 7;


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

// Incidents (schema 7, plan v7 S2; SPEC §2, ADR 0001). A report is evidence and never changes; an incident is the
// real-world event one or more reports describe. Every report belongs to exactly one incident through report_links.
// `events` is the one append-only history: an event belongs to an incident (opened, linked, verified, status, priority)
// or to a report (received, AI result). A report's own events follow it when it is linked to another incident.
const INCIDENTS = `
create table incidents (
  id          text primary key,
  status      text not null check (status in ('open', 'verified', 'dismissed', 'in_response', 'resolved', 'closed', 'merged')),
  priority    text check (priority is null or priority in ('urgent', 'high', 'medium', 'low')),
  reopened    integer not null default 0 check (reopened in (0, 1)),
  created_at  text not null,
  updated_at  text not null
);
create table report_links (
  report_id   text primary key references reports (id),
  incident_id text not null references incidents (id),
  linked_at   text not null
);
create index report_links_incident on report_links (incident_id);
create table events (
  id           integer primary key autoincrement,
  incident_id  text references incidents (id),
  report_id    text references reports (id),
  type         text not null check (type in (
                 'report_received', 'assessment_generated', 'assessment_unavailable',
                 'incident_opened', 'report_linked_in', 'report_linked_out', 'merged', 'reopened',
                 'verified', 'status_changed', 'priority_set')),
  actor_kind   text not null check (actor_kind in ('coordinator', 'field_responder', 'system', 'citizen')),
  user_id      text,
  username     text,
  organisation text,
  from_value   text,
  to_value     text,
  note         text check (note is null or length(note) <= 1000),
  at           text not null,
  check (incident_id is not null or report_id is not null),
  check ((actor_kind in ('coordinator', 'field_responder')) = (user_id is not null))
);
create index events_incident on events (incident_id, id);
create index events_report on events (report_id, id);
create trigger events_no_update before update on events
begin select raise(abort, 'events is append-only'); end;
create trigger events_no_delete before delete on events
begin select raise(abort, 'events is append-only'); end;
`;

// People counts verified by a coordinator (schema 7, S4; SPEC §9). Additive with `if not exists`, like ACCESS, while no
// real data exists. Append-only: a later verification is a new row; the view shows the latest and the history keeps all.
// Report-sourced counts are not stored here: they are read from the report itself, so they can never drift from it.
const PEOPLE = `
create table if not exists people_counts (
  id           integer primary key autoincrement,
  incident_id  text not null references incidents (id),
  condition    text not null check (condition in ('possibly_trapped', 'injured', 'needs_help')),
  min          integer not null check (min >= 0 and min <= 100000),
  max          integer check (max is null or (max >= min and max <= 100000)),
  note         text check (note is null or length(note) <= 1000),
  user_id      text not null,
  username     text not null,
  organisation text not null,
  at           text not null
);
create index if not exists people_counts_incident on people_counts (incident_id, id);
create trigger if not exists people_counts_no_update before update on people_counts
begin select raise(abort, 'people_counts is append-only'); end;
create trigger if not exists people_counts_no_delete before delete on people_counts
begin select raise(abort, 'people_counts is append-only'); end;
`;

// AI suggestions and the coordinator's decision on each (schema 7, S5; SPEC §2, N5). Additive like PEOPLE. A suggestion
// is written by the system when an assessment is stored; only the decision columns may be filled, once, by a
// coordinator. Never deleted. Accepting one runs the normal link / priority write under the coordinator's name.
const SUGGESTIONS = `
create table if not exists suggestions (
  id                integer primary key autoincrement,
  kind              text not null check (kind in ('link', 'priority')),
  report_id         text not null references reports (id),
  target_report_id  text references reports (id),
  value             text check (value is null or value in ('urgent', 'high', 'medium', 'low')),
  provider          text not null,
  model             text not null,
  prompt_version    text not null,
  created_at        text not null,
  decision          text check (decision is null or decision in ('accepted', 'rejected')),
  decided_user_id   text,
  decided_username  text,
  decided_organisation text,
  decided_at        text,
  note              text check (note is null or length(note) <= 1000),
  check ((kind = 'link') = (target_report_id is not null)),
  check ((kind = 'priority') = (value is not null)),
  check ((decision is null) = (decided_at is null))
);
create unique index if not exists suggestions_once on suggestions (kind, report_id, coalesce(target_report_id, ''), coalesce(value, ''));
create index if not exists suggestions_report on suggestions (report_id);
create trigger if not exists suggestions_decided_once before update on suggestions
when old.decision is not null or new.kind is not old.kind or new.report_id is not old.report_id
  or new.target_report_id is not old.target_report_id or new.value is not old.value or new.created_at is not old.created_at
  or new.provider is not old.provider or new.model is not old.model or new.prompt_version is not old.prompt_version
  or new.decision is null or new.decided_user_id is null or new.decided_at is null
begin select raise(abort, 'a suggestion is decided once and never changed'); end;
create trigger if not exists suggestions_no_delete before delete on suggestions
begin select raise(abort, 'suggestions is append-only'); end;
`;

// Teams and missions (schema 7, S6; SPEC §2). Additive like PEOPLE. Every team is simulated in the demo (the CHECK says
// so). A mission row holds its current status, which only moves forward through missions.ts; its history is
// mission_updates (append-only, who and when). Missions are never deleted.
// S8b (owner, 7 Nov 2026): a team's shared position while en route (the field phone's GPS, or the SIMULATED demo walk),
// and a citizen's signal to the team at their report. Both are append-only history.
const TRACKING = `
create table if not exists team_positions (
  id          integer primary key autoincrement,
  mission_id  text not null references missions (id),
  lat         real not null check (lat between -90 and 90),
  lon         real not null check (lon between -180 and 180),
  source      text not null check (source in ('gps', 'simulated')),
  user_id     text not null,
  username    text not null,
  at          text not null
);
create index if not exists team_positions_mission on team_positions (mission_id, id);
create trigger if not exists team_positions_no_update before update on team_positions
begin select raise(abort, 'team_positions is append-only'); end;
create trigger if not exists team_positions_no_delete before delete on team_positions
begin select raise(abort, 'team_positions is append-only'); end;
create table if not exists signals (
  id          integer primary key autoincrement,
  report_id   text not null references reports (id),
  mission_id  text not null references missions (id),
  at          text not null
);
create index if not exists signals_report on signals (report_id, id);
create index if not exists signals_mission on signals (mission_id, id);
create trigger if not exists signals_no_update before update on signals
begin select raise(abort, 'signals is append-only'); end;
create trigger if not exists signals_no_delete before delete on signals
begin select raise(abort, 'signals is append-only'); end;
`;

// Only a mission's status may change (S6; the requester columns were added by the S6 review).
const MISSIONS_ONLY_STATUS = `create trigger if not exists missions_only_status before update on missions
when new.id is not old.id or new.incident_id is not old.incident_id or new.team is not old.team or new.brief is not old.brief
  or new.requested_user_id is not old.requested_user_id or new.requested_username is not old.requested_username
  or new.requested_organisation is not old.requested_organisation or new.created_at is not old.created_at
begin select raise(abort, 'only a mission''s status changes; missions are never rewritten'); end;`;

const MISSIONS = `
create table if not exists teams (
  name          text primary key check (length(name) between 1 and 120),
  organisation  text not null,
  capabilities  text not null default '',
  simulated     integer not null default 1 check (simulated = 1),
  -- S8: a declared base (a real station), for "nearest free team"; a fixed attribute, never a tracked position
  base_lat      real,
  base_lon      real,
  base_label    text
);
create table if not exists missions (
  id                      text primary key,
  incident_id             text not null references incidents (id),
  team                    text not null references teams (name),
  status                  text not null check (status in ('requested', 'acknowledged', 'en_route', 'on_site', 'completion_reported', 'completed', 'aborted')),
  brief                   text not null check (length(brief) between 1 and 500),
  requested_user_id       text not null,
  requested_username      text not null,
  requested_organisation  text not null,
  created_at              text not null,
  updated_at              text not null
);
create index if not exists missions_incident on missions (incident_id);
create index if not exists missions_team on missions (team, status);
${MISSIONS_ONLY_STATUS}
create trigger if not exists missions_no_delete before delete on missions
begin select raise(abort, 'missions are never deleted (append-only history)'); end;
create table if not exists mission_updates (
  id            integer primary key autoincrement,
  mission_id    text not null references missions (id),
  from_status   text,
  to_status     text not null,
  rescued       integer check (rescued is null or (rescued >= 0 and rescued <= 10000)),
  note          text check (note is null or length(note) <= 1000),
  user_id       text not null,
  username      text not null,
  organisation  text not null,
  at            text not null
);
create index if not exists mission_updates_mission on mission_updates (mission_id, id);
create trigger if not exists mission_updates_no_update before update on mission_updates
begin select raise(abort, 'mission_updates is append-only'); end;
create trigger if not exists mission_updates_no_delete before delete on mission_updates
begin select raise(abort, 'mission_updates is append-only'); end;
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
create trigger report_events_no_update before update on report_events
begin select raise(abort, 'report_events is append-only'); end;
create trigger report_events_no_delete before delete on report_events
begin select raise(abort, 'report_events is append-only'); end;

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
  -- schema 7, filled by S5 (AI-5); empty for assessments made before
  uncertainty                  text    not null default '[]',
  summary                      text    not null default '',
  primary key (report_id, report_version),
  check (status = 'ok' or failure_reason is not null)
);
` + INCIDENTS + ACCESS + PEOPLE + SUGGESTIONS + MISSIONS;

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
function schemaPlan(db: Database.Database): "ok" | "create" {
  const version = db.pragma("user_version", { simple: true }) as number;
  if (version === SCHEMA_VERSION) return "ok";
  const hasReports = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'reports'").get();
  if (version === 0 && !hasReports) return "create";
  throw new DbError(
    "QS_OLD_SCHEMA",
    `database schema version ${version} does not match ${SCHEMA_VERSION}; move the file aside (schema 7 starts fresh, ADR 0005; the old file is not changed)`,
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

// S8: a teams table made before S8 gets the three base columns, once, in one write-locked transaction that checks again
// first (two processes may open the file together). An up-to-date file is left untouched.
function addTeamBaseColumns(db: Database.Database): void {
  const missing = () => !(db.prepare("select name from pragma_table_info('teams')").all() as { name: string }[]).some((c) => c.name === "base_lat");
  if (!missing()) return;
  db.transaction(() => {
    if (!missing()) return;
    db.exec("alter table teams add column base_lat real; alter table teams add column base_lon real; alter table teams add column base_label text;");
  }).immediate();
}

// A file made before the S6 review has the missions trigger without the requester columns. Replace it once, inside one
// write-locked transaction that checks again first, so two processes opening the file together never interleave the
// drop and the create. An up-to-date file is left untouched: opening it changes no schema.
function upgradeMissionsTrigger(db: Database.Database): void {
  const outdated = () => {
    const row = db.prepare("select sql from sqlite_master where type = 'trigger' and name = 'missions_only_status'").get() as { sql: string } | undefined;
    return !!row && !row.sql.includes("requested_organisation"); // the column the S6 review added marks the current version
  };
  if (!outdated()) return;
  db.transaction(() => {
    if (!outdated()) return;
    db.exec("drop trigger missions_only_status");
    db.exec(MISSIONS_ONLY_STATUS);
  }).immediate();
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
    db.exec(ACCESS); // idempotent; see ACCESS above
    db.exec(PEOPLE); // idempotent; see PEOPLE above
    db.exec(SUGGESTIONS); // idempotent; see SUGGESTIONS above
    db.exec(MISSIONS); // idempotent; see MISSIONS above
    upgradeMissionsTrigger(db);
    addTeamBaseColumns(db);
    db.exec(TRACKING); // idempotent; see TRACKING above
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
