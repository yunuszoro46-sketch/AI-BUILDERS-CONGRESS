-- The schema at version 5 (commit 9b868b0), kept so the refusal of old files can be tested (db.schema7.test.ts, ADR 0005).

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
