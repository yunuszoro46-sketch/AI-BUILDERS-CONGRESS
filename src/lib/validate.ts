// Validates the report object a phone POSTs (plan section 4, "Report object" and
// "Gateway API contract"). Pure. Returns only the known fields, so a client cannot set
// state, received_at or anything else the gateway owns.

export type Report = {
  id: string;
  kind: "sos" | "hazard";
  device_id: string;
  created_at: string;
  lat: number;
  lon: number;
  accuracy_m: number;
  location_source: "gnss" | "manual";
  people?: "1" | "2-5" | "6+";
  situation?: "trapped" | "injured" | "fire" | "medical" | "other" | "unknown";
  hazard_type?: "blocked" | "flood" | "fire";
  edge_id?: string;
  note?: string;
  // SOS only (plan section 1a, T16): copied from the phone's Medical ID when present.
  name?: string;
  blood_group?: "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-" | "unknown";
  age?: number;
  lang: "bn" | "en";
  app_version: string;
};

export type ValidationResult = { ok: true; report: Report } | { ok: false; reason: string };

// Lowercase, as crypto.randomUUID() makes it. Uppercase would let one report become two rows.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// ISO-8601 with Z or a numeric offset. Without one the server would read it in its own timezone.
export const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const NOTE_MAX = 140;
const NAME_MAX = 60;
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"] as const;
const EDGE_ID_MAX = 64;
const APP_VERSION_MAX = 32;
const ACCURACY_MAX_M = 100000;
// Deliberately wide. A phone whose clock was reset must not lose an SOS here; judging the phone's
// clock is the dashboard's job (it flags created_at ahead of received_at).
const CREATED_AT_MIN = Date.UTC(2020, 0, 1);
const CREATED_AT_MAX = Date.UTC(2100, 0, 1);

// V8's Date.parse rolls 2026-02-31 over to 3 March and reads T24:00 as the next day, so the literal text
// would be stored while meaning another moment. Check the calendar fields as written (R8).
function isRealDateTime(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) return false;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const sec = m[6] === undefined ? 0 : Number(m[6]);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || sec > 59) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate(); // day 0 of next month = last day of this one
}

// R12. An edge id is "min-max-key": two different positive integer node ids, smaller first, then a key.
// Surrounding whitespace is trimmed; anything else that does not match is refused (a reversed id is not
// rewritten, because the graph's ids are canonical and a hazard must name exactly one edge). Whether the
// edge exists in the ward graph is the gateway's check (graph-edges.ts); this only checks the shape.
const EDGE_ID_SHAPE = /^([1-9]\d{0,14})-([1-9]\d{0,14})-(0|[1-9]\d{0,2})$/; // no leading zeros, node ids start at 1
export function normalizeEdgeId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if ([...t].length > EDGE_ID_MAX) return null;
  const m = EDGE_ID_SHAPE.exec(t);
  if (!m) return null;
  return Number(m[1]) < Number(m[2]) ? t : null;
}

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): v is T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v);
}

function inRange(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

export function validateReport(input: unknown): ValidationResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, reason: "body: must be a JSON object" };
  }
  const b = input as Record<string, unknown>;
  const fail = (reason: string): ValidationResult => ({ ok: false, reason });

  if (!isUuid(b.id)) return fail("id: must be a lowercase UUID");
  if (!oneOf(b.kind, ["sos", "hazard"] as const)) return fail("kind: must be sos or hazard");
  if (!isUuid(b.device_id)) return fail("device_id: must be a lowercase UUID");
  if (typeof b.created_at !== "string" || !ISO_WITH_ZONE.test(b.created_at) || Number.isNaN(Date.parse(b.created_at)) || !isRealDateTime(b.created_at)) {
    return fail("created_at: must be an ISO-8601 time ending in Z or an offset");
  }
  const createdMs = Date.parse(b.created_at);
  if (createdMs < CREATED_AT_MIN || createdMs >= CREATED_AT_MAX) {
    return fail("created_at: must be between 2020-01-01 and 2099-12-31");
  }
  if (!inRange(b.lat, -90, 90)) return fail("lat: must be a number between -90 and 90");
  if (!inRange(b.lon, -180, 180)) return fail("lon: must be a number between -180 and 180");
  if (!inRange(b.accuracy_m, 0, ACCURACY_MAX_M)) return fail(`accuracy_m: must be a number from 0 to ${ACCURACY_MAX_M}`);
  if (!oneOf(b.location_source, ["gnss", "manual"] as const)) return fail("location_source: must be gnss or manual");

  if (b.people !== undefined && !oneOf(b.people, ["1", "2-5", "6+"] as const)) {
    return fail("people: must be 1, 2-5 or 6+");
  }
  if (b.situation !== undefined && !oneOf(b.situation, ["trapped", "injured", "fire", "medical", "other", "unknown"] as const)) {
    return fail("situation: must be trapped, injured, fire, medical, other or unknown");
  }

  if (b.kind === "hazard") {
    if (!oneOf(b.hazard_type, ["blocked", "flood", "fire"] as const)) {
      return fail("hazard_type: a hazard report needs blocked, flood or fire");
    }
    const edge = normalizeEdgeId(b.edge_id);
    if (edge === null) {
      return fail("edge_id: a hazard report needs an edge id like 123-456-0 (smaller node id first)");
    }
  } else {
    if (b.hazard_type !== undefined) return fail("hazard_type: not allowed on an sos report");
    if (b.edge_id !== undefined) return fail("edge_id: not allowed on an sos report");
  }

  // Profile fields: SOS only. A hazard carrying one is refused, not trimmed.
  for (const f of ["name", "blood_group", "age"] as const) {
    if (b.kind === "hazard" && b[f] !== undefined) return fail(`${f}: not allowed on a hazard report`);
  }
  if (b.name !== undefined) {
    if (typeof b.name !== "string") return fail("name: must be a string");
    const len = [...b.name].length;
    if (len < 1 || len > NAME_MAX) return fail(`name: 1 to ${NAME_MAX} characters`);
  }
  if (b.blood_group !== undefined && !oneOf(b.blood_group, BLOOD_GROUPS)) {
    return fail("blood_group: must be A+, A-, B+, B-, AB+, AB-, O+, O- or unknown");
  }
  if (b.age !== undefined && !(Number.isInteger(b.age) && (b.age as number) >= 0 && (b.age as number) <= 120)) {
    return fail("age: must be a whole number from 0 to 120");
  }

  if (b.note !== undefined) {
    if (typeof b.note !== "string") return fail("note: must be a string");
    if ([...b.note].length > NOTE_MAX) return fail(`note: at most ${NOTE_MAX} characters`);
  }
  if (!oneOf(b.lang, ["bn", "en"] as const)) return fail("lang: must be bn or en");
  if (typeof b.app_version !== "string" || b.app_version === "" || [...b.app_version].length > APP_VERSION_MAX) {
    return fail(`app_version: must be 1 to ${APP_VERSION_MAX} characters`);
  }

  const report: Report = {
    id: b.id,
    kind: b.kind,
    device_id: b.device_id,
    created_at: b.created_at,
    lat: b.lat,
    lon: b.lon,
    accuracy_m: b.accuracy_m,
    location_source: b.location_source,
    lang: b.lang,
    app_version: b.app_version,
  };
  if (b.people !== undefined) report.people = b.people as Report["people"];
  if (b.situation !== undefined) report.situation = b.situation as Report["situation"];
  if (b.kind === "hazard") {
    report.hazard_type = b.hazard_type as Report["hazard_type"];
    report.edge_id = normalizeEdgeId(b.edge_id) as string;
  }
  if (b.note !== undefined) report.note = b.note as string;
  if (b.name !== undefined) report.name = b.name as string;
  if (b.blood_group !== undefined) report.blood_group = b.blood_group as Report["blood_group"];
  if (b.age !== undefined) report.age = b.age as number;
  return { ok: true, report };
}
