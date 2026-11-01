import Database from "better-sqlite3";

// One SQLite connection per process, opened lazily on the first request (never at import or
// build time). The path comes from DB_PATH; tests use ":memory:".
//
// State words stored here are the gateway words from plan section 4: received, acknowledged,
// confirmed, cleared. Routes map `received` to `gateway` only when calling transition().

const SCHEMA = `
create table if not exists reports (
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
  lang             text not null check (lang in ('bn', 'en')),
  app_version      text not null,
  state            text not null default 'received' check (state in ('received', 'acknowledged', 'confirmed', 'cleared')),
  received_at      text not null,
  state_changed_at text,
  cleared_reason   text,
  receipt          text not null
);
create index if not exists reports_received_at on reports (received_at);
create index if not exists reports_hazard_edge on reports (edge_id, state) where kind = 'hazard';
`;

type Holder = typeof globalThis & { __quakeshieldDb?: { path: string; db: Database.Database } };
const holder = globalThis as Holder;

export function getDb(): Database.Database {
  const path = process.env.DB_PATH || "gateway.db";
  const open = holder.__quakeshieldDb;
  if (open && open.path === path) return open.db;
  closeDb();

  const db = new Database(path);
  try {
    db.pragma("journal_mode = WAL");
    // A receipt is a promise the report is on disk; power loss is the expected failure here.
    db.pragma("synchronous = FULL");
    db.pragma("busy_timeout = 5000");
    db.exec(SCHEMA);
  } catch (err) {
    db.close();
    throw err;
  }
  holder.__quakeshieldDb = { path, db };
  return db;
}

export function closeDb(): void {
  const open = holder.__quakeshieldDb;
  holder.__quakeshieldDb = undefined;
  if (open && open.db.open) open.db.close();
}
