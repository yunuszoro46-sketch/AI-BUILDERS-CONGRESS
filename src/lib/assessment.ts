// The AI assessment contract (AI-triage slice, task 1). Pure; no I/O, no provider, no database.
//
// Owns: the shape of an incident assessment, the safe fallback, and the validator that decides whether text
// from a model may be stored and shown. Whatever a model returns is untrusted: only an object that passes
// validateAssessment() is ever persisted or displayed.
// Must not: call a provider, read the database, change a report's authoritative state (that is state.ts), or
// treat a model's words as fact. An assessment is a suggestion for a human reviewer, never a decision.
// To extend: add a value to INCIDENT_TYPES / PRIORITIES, bump PROMPT_VERSION, and extend assessment.test.ts.

export const INCIDENT_TYPES = [
  "building_damage",
  "road_blockage",
  "fire",
  "injury",
  "possible_trapped_people",
  "utility_damage",
  "other",
  "unclassified",
] as const;
export const PRIORITIES = ["urgent", "high", "medium", "low", "unknown"] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];
export type Priority = (typeof PRIORITIES)[number];

export type IncidentAssessment = {
  incident_type: IncidentType;
  priority: Priority;
  confidence: number; // 0..1, the model's own estimate, shown to the reviewer, never treated as a probability of truth
  evidence: string[]; // what in the report supports this, quoted or paraphrased from the report only
  missing_information: string[];
  possible_related_report_ids: string[]; // suggestions only; reports are never merged automatically
  recommended_human_action: string;
  uncertainty: string[]; // S5: what the report leaves uncertain or the reporter was unsure about, in plain words
  summary: string; // S5: one sentence a coordinator can read first; empty only when unclassified
  requires_human_review: true;
};

// A report as the model may see it. Only the fields needed for triage: no device id, no name, no blood group.
export type NearbyReport = { id: string; kind: "sos" | "hazard"; summary: string; distance_m: number; age_minutes: number };
export type AssessmentInput = {
  report_id: string;
  kind: "sos" | "hazard";
  lang: "bn" | "en";
  created_at: string;
  text: string | null; // the free-text note, if any
  situation?: string;
  people?: string;
  hazard_type?: string;
  lat: number;
  lon: number;
  nearby: NearbyReport[]; // only when duplicate detection is wanted; at most a handful
};

// Reports are immutable today; an edit would bump this. Kept here (no imports) so any module can read it without
// pulling in the assessment store.
export const REPORT_VERSION = 1;
export const PROMPT_VERSION = "triage-v2"; // v2 (S5): adds uncertainty and summary
export const CONFIDENCE_FLOOR = 0.6; // below this a classification is shown as unclassified (invariant 6)

export const SAFE_FALLBACK: Readonly<IncidentAssessment> = Object.freeze({
  incident_type: "unclassified",
  priority: "unknown",
  confidence: 0,
  evidence: Object.freeze([]) as unknown as string[],
  missing_information: Object.freeze(["AI assessment unavailable"]) as unknown as string[],
  possible_related_report_ids: Object.freeze([]) as unknown as string[],
  recommended_human_action: "Human review required",
  uncertainty: Object.freeze([]) as unknown as string[],
  summary: "",
  requires_human_review: true,
});

// A fresh, editable copy of the fallback.
export function unavailableAssessment(): IncidentAssessment {
  return structuredClone(SAFE_FALLBACK) as IncidentAssessment;
}

const MAX_LIST = 8;
const MAX_RELATED = 5;
const MAX_TEXT = 200;

// ---- unsafe certainty -----------------------------------------------------------------------------------------
// The AI must never certify safety or danger, promise rescue, or state that people are trapped as fact. This is a
// best-effort screen for obvious phrasing in English and Bangla, not a proof: the human reviewer is the safeguard.

const NEGATION = /\b(not|no|never|cannot|can't|cant|isn't|aren't|don't|doesn't|unverified|unconfirmed|without|unable|neither|nor|may|might|possible|possibly)\b/;
const SUBJECT = "(?:building|house|home|structure|area|location|place|road|route|shelter|zone|site)";
const UNSAFE_EN: RegExp[] = [
  new RegExp(`\\b${SUBJECT}\\s+(?:is|are|was|looks|appears|seems|remains|has been)\\s+(?:now\\s+)?(?:structurally\\s+|completely\\s+|fully\\s+|totally\\s+)*safe\\b`),
  /\bsafe (?:route|to enter|to return|to stay|zone|to go|to use)\b/,
  /\b(?:certified|declared|confirmed|verified|deemed)(?: as)? safe\b/,
  /\brescue(?: (?:teams?|crews?|workers?|units?))? (?:is|are|will be|has been|have been) (?:on (?:the|its|their) way|coming|dispatched|arriving|sent)\b/,
  /\bhelp (?:is|are) (?:coming|on (?:the|its|their) way|arriving)\b/,
  /\b(?:ai|model|system) (?:confirms?|confirmed|verifies|verified|certifies|certified)\b/,
  /\b(?:people|persons|victims|residents|someone|\d+ people) (?:are|were|is) (?:definitely |certainly |confirmed )?trapped\b/,
  /\bno (?:one|people|persons|victims) (?:is|are|was|were) (?:trapped|injured|inside)\b/,
  /\b(?:will|is going to|about to) collapse\b/,
  /\bno (?:danger|risk|hazard|need for rescue|injuries|damage)\b/,
  /\b(?:building|structure|house)\s+is\s+(?:structurally\s+)?unsafe\b/,
  /\bstructurally sound\b/,
];
const UNSAFE_BN: RegExp[] = [
  /(?:ভবন|বিল্ডিং|এলাকা|রাস্তা|স্থান|বাড়ি)(?:টি|টা)?\s*নিরাপদ(?!\s*(?:নয়|না|নেই))/u,
  /উদ্ধারকারী দল (?:আসছে|রওনা|পৌঁছে)/u,
  /সাহায্য আসছে/u,
];

// Returns the offending phrase, or null if the text is cautious.
export function findUnsafeClaim(text: string): string | null {
  const t = text.toLowerCase();
  for (const re of UNSAFE_EN) {
    const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
    for (const m of t.matchAll(new RegExp(re.source, flags))) {
      // Look at the same sentence before the match: "cannot confirm the route is safe" is cautious, not a claim.
      const before = t.slice(0, m.index).split(/[.;!?\n]/).pop() ?? "";
      if (!NEGATION.test(before.slice(-40))) return m[0];
    }
  }
  for (const re of UNSAFE_BN) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

// ---- validation -----------------------------------------------------------------------------------------------

export type ValidationOutcome = { ok: true; assessment: IncidentAssessment } | { ok: false; reason: string };
// reportText (S5): when given, every evidence item must be a quote from it, so a model cannot present words from another
// report, or its own paraphrase, as what this reporter said. (It does not stop a neighbour's text from influencing the
// other fields; the human reviewer remains the safeguard.)
export type ValidationContext = { ownReportId: string; knownReportIds: ReadonlySet<string>; reportText?: string | null };
const MAX_SUMMARY = 300;
const MIN_EVIDENCE = 3; // letters; a shorter quote (e.g. "a") is found in every text and proves nothing
// The same text however it was typed: Unicode NFC (precomposed and decomposed Bangla), no zero-width characters, straight
// quotes, one space, lower case (locale-independent).
const normal = (t: string) =>
  t.normalize("NFC").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"').toLowerCase().replace(/\s+/g, " ").trim();

const isOneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const fail = (reason: string): ValidationOutcome => ({ ok: false, reason });
const shortTexts = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= MAX_LIST && v.every((s) => typeof s === "string" && s.trim() !== "" && [...s].length <= MAX_TEXT);

// Accepts the model's output as an object or as JSON text. Returns only the known fields, as copies. The reason
// codes are stable so they can be stored and tested.
export function validateAssessment(raw: unknown, ctx: ValidationContext): ValidationOutcome {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return fail("invalid_json");
    }
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail("not_an_object");
  const o = value as Record<string, unknown>;

  if (!isOneOf(o.incident_type, INCIDENT_TYPES)) return fail("invalid_incident_type");
  if (!isOneOf(o.priority, PRIORITIES)) return fail("invalid_priority");
  if (typeof o.confidence !== "number" || !Number.isFinite(o.confidence) || o.confidence < 0 || o.confidence > 1) return fail("invalid_confidence");
  if (o.requires_human_review !== true) return fail("human_review_not_required");

  if (!shortTexts(o.evidence) || o.evidence.some((e) => [...normal(e)].length < MIN_EVIDENCE)) return fail("invalid_evidence");
  if (o.incident_type !== "unclassified" && o.evidence.length === 0) return fail("missing_evidence");
  if (!shortTexts(o.missing_information)) return fail("invalid_missing_information");

  if (!Array.isArray(o.possible_related_report_ids) || !o.possible_related_report_ids.every((s) => typeof s === "string")) return fail("invalid_related_ids");
  const related = [...new Set(o.possible_related_report_ids as string[])];
  if (related.length > MAX_RELATED) return fail("invalid_related_ids");
  if (related.some((id) => id === ctx.ownReportId || !ctx.knownReportIds.has(id))) return fail("unknown_report_id");

  const action = o.recommended_human_action;
  if (typeof action !== "string" || action.trim() === "" || [...action].length > MAX_TEXT) return fail("invalid_recommended_action");

  if (!Array.isArray(o.uncertainty) || !(o.uncertainty.length === 0 || shortTexts(o.uncertainty))) return fail("invalid_uncertainty");
  const summary = o.summary;
  if (typeof summary !== "string" || [...summary].length > MAX_SUMMARY) return fail("invalid_summary");
  if (summary.trim() === "" && o.incident_type !== "unclassified") return fail("invalid_summary");

  for (const text of [...o.evidence, ...o.missing_information, ...(o.uncertainty as string[]), summary, action]) if (findUnsafeClaim(text)) return fail("unsafe_claim");

  if (ctx.reportText !== undefined) {
    const source = normal(ctx.reportText ?? "");
    if ((o.evidence as string[]).some((e) => !source.includes(normal(e)))) return fail("evidence_not_in_report");
  }

  return {
    ok: true,
    assessment: {
      incident_type: o.incident_type,
      priority: o.priority,
      confidence: o.confidence,
      evidence: [...o.evidence],
      missing_information: [...o.missing_information],
      possible_related_report_ids: related,
      recommended_human_action: action,
      uncertainty: [...(o.uncertainty as string[])],
      summary,
      requires_human_review: true,
    },
  };
}

// Invariant 6: a low-confidence classification is shown as unclassified, never as a guess. The model's evidence and
// confidence are kept so the reviewer can see why. An unclassified assessment always has unknown priority.
// S5 review: nothing of the guess stays on screen either: no summary, no link suggestions.
export function applyConfidenceFloor(a: IncidentAssessment): IncidentAssessment {
  if (a.incident_type === "unclassified") return { ...a, priority: "unknown", summary: "", possible_related_report_ids: [] };
  if (a.confidence >= CONFIDENCE_FLOOR) return a;
  return {
    ...a,
    incident_type: "unclassified",
    priority: "unknown",
    summary: "",
    possible_related_report_ids: [],
    missing_information: [...a.missing_information, "AI confidence below threshold"].slice(0, MAX_LIST),
  };
}
