import { describe, expect, it } from "vitest";
import {
  applyConfidenceFloor,
  CONFIDENCE_FLOOR,
  findUnsafeClaim,
  INCIDENT_TYPES,
  PRIORITIES,
  PROMPT_VERSION,
  SAFE_FALLBACK,
  unavailableAssessment,
  validateAssessment,
  type IncidentAssessment,
} from "./assessment";

// Task 1 of the AI-triage slice: the contract between any AI provider and the rest of the system. Whatever a
// model says is untrusted text; only an object that passes validateAssessment() is ever stored or shown.

const OWN = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f730001";
const OTHER = "3f2b1c9e-5a7d-4e61-9b0a-2c8d4f730002";
const ctx = { ownReportId: OWN, knownReportIds: new Set([OWN, OTHER]) as ReadonlySet<string> };

const good: IncidentAssessment = {
  incident_type: "building_damage",
  priority: "high",
  confidence: 0.82,
  evidence: ["Report says the rear wall of a three-storey building has a large crack."],
  missing_information: ["Number of people inside", "Whether the building is still being used"],
  possible_related_report_ids: [OTHER],
  recommended_human_action: "Human review required: ask a reviewer to confirm the damage with the reporter.",
  uncertainty: ["Whether anyone is inside is not stated"],
  summary: "Possible damage to a three-storey building; not confirmed.",
  requires_human_review: true,
};
const v = (raw: unknown) => validateAssessment(raw, ctx);
const reasonOf = (raw: unknown) => { const r = v(raw); return r.ok ? "" : r.reason; };

describe("constants", () => {
  it("has the eight incident types and five priorities from the contract", () => {
    expect([...INCIDENT_TYPES]).toEqual(["building_damage", "road_blockage", "fire", "injury", "possible_trapped_people", "utility_damage", "other", "unclassified"]);
    expect([...PRIORITIES]).toEqual(["urgent", "high", "medium", "low", "unknown"]);
  });
  it("has a prompt version string and a confidence floor of 0.6", () => {
    expect(PROMPT_VERSION).toMatch(/^triage-v\d+$/);
    expect(CONFIDENCE_FLOOR).toBe(0.6);
  });
});

describe("the safe fallback", () => {
  it("is exactly the contract's fallback", () => {
    expect(SAFE_FALLBACK).toEqual({
      incident_type: "unclassified",
      priority: "unknown",
      confidence: 0,
      evidence: [],
      missing_information: ["AI assessment unavailable"],
      possible_related_report_ids: [],
      recommended_human_action: "Human review required",
      uncertainty: [],
      summary: "",
      requires_human_review: true,
    });
  });
  it("passes its own validator", () => {
    expect(v(SAFE_FALLBACK).ok).toBe(true);
  });
  it("unavailableAssessment() returns an independent copy, so one caller cannot change the fallback for all", () => {
    const a = unavailableAssessment();
    a.missing_information.push("tampered");
    a.priority = "urgent";
    expect(unavailableAssessment()).toEqual(SAFE_FALLBACK);
    expect(SAFE_FALLBACK.missing_information).toEqual(["AI assessment unavailable"]);
  });
  it("the fallback object is frozen", () => {
    expect(Object.isFrozen(SAFE_FALLBACK)).toBe(true);
  });
});

describe("validateAssessment: a good assessment", () => {
  it("is accepted and returned unchanged", () => {
    const r = v(good);
    expect(r).toEqual({ ok: true, assessment: good });
  });
  it("accepts the same object as a JSON string", () => {
    expect(v(JSON.stringify(good))).toEqual({ ok: true, assessment: good });
  });
  it("accepts an unclassified assessment with no evidence", () => {
    expect(v({ ...good, incident_type: "unclassified", priority: "unknown", confidence: 0.1, evidence: [], possible_related_report_ids: [] }).ok).toBe(true);
  });
  it("strips fields it does not know, so nothing extra (reasoning text, debug data) is stored or shown", () => {
    const r = v({ ...good, chain_of_thought: "secret reasoning", debug: { raw: 1 } });
    expect(r.ok && Object.keys(r.assessment).sort()).toEqual(Object.keys(good).sort());
  });
  it("accepts Bangla and mixed-language text in the free-text fields", () => {
    const bn = { ...good, evidence: ["রিপোর্টে বলা হয়েছে পেছনের দেয়ালে বড় ফাটল আছে (wall crack, third floor)"], missing_information: ["ভেতরে কতজন আছে"] };
    expect(v(bn).ok).toBe(true);
  });
  it("returns copies: changing the result does not change the input", () => {
    const input = structuredClone(good);
    const r = v(input);
    if (r.ok) r.assessment.evidence.push("x");
    expect(input.evidence).toHaveLength(1);
  });
});

describe("validateAssessment: malformed output is refused with a stable reason", () => {
  it.each([
    ["invalid JSON text", "{not json", "invalid_json"],
    ["empty string", "", "invalid_json"],
    ["a JSON array", "[1,2]", "not_an_object"],
    ["null", null, "not_an_object"],
    ["a number", 42, "not_an_object"],
    ["undefined", undefined, "not_an_object"],
    ["an array object", [good], "not_an_object"],
  ])("%s", (_n, raw, reason) => {
    expect(reasonOf(raw)).toBe(reason);
  });

  it("an unknown incident_type", () => expect(reasonOf({ ...good, incident_type: "earthquake_proof_shelter" })).toBe("invalid_incident_type"));
  it("a missing incident_type", () => expect(reasonOf({ ...good, incident_type: undefined })).toBe("invalid_incident_type"));
  it("an unknown priority", () => expect(reasonOf({ ...good, priority: "critical" })).toBe("invalid_priority"));
  it.each([-0.01, 1.01, Number.NaN, Infinity, "0.8", null, undefined])("confidence %j", (c) => {
    expect(reasonOf({ ...good, confidence: c })).toBe("invalid_confidence");
  });
  it.each([0, 0.6, 1])("confidence %j is fine", (c) => expect(v({ ...good, confidence: c }).ok).toBe(true));

  it.each([false, undefined, "true", 1, null])("requires_human_review %j", (flag) => {
    expect(reasonOf({ ...good, requires_human_review: flag })).toBe("human_review_not_required");
  });

  it("empty evidence on a classified assessment", () => expect(reasonOf({ ...good, evidence: [] })).toBe("missing_evidence"));
  it("empty evidence is accepted only when the type is unclassified", () => {
    expect(v({ ...good, incident_type: "other", evidence: [] }).ok).toBe(false);
  });
  it.each([["a string", "text"], ["numbers", [1, 2]], ["null", null]])("evidence that is %s", (_n, evidence) => {
    expect(reasonOf({ ...good, evidence })).toBe("invalid_evidence");
  });
  it("too many or too long evidence items", () => {
    expect(reasonOf({ ...good, evidence: Array.from({ length: 9 }, (_, i) => `item ${i}`) })).toBe("invalid_evidence");
    expect(reasonOf({ ...good, evidence: ["x".repeat(201)] })).toBe("invalid_evidence");
    expect(v({ ...good, evidence: ["x".repeat(200)] }).ok).toBe(true);
  });
  it("blank evidence items", () => expect(reasonOf({ ...good, evidence: ["  "] })).toBe("invalid_evidence"));

  it("missing_information must be a list of short strings", () => {
    expect(reasonOf({ ...good, missing_information: "none" })).toBe("invalid_missing_information");
    expect(reasonOf({ ...good, missing_information: [3] })).toBe("invalid_missing_information");
    expect(reasonOf({ ...good, missing_information: Array.from({ length: 9 }, (_, i) => `m${i}`) })).toBe("invalid_missing_information");
    expect(v({ ...good, missing_information: [] }).ok).toBe(true);
  });

  it("recommended_human_action must be a non-empty string of at most 200 characters", () => {
    expect(reasonOf({ ...good, recommended_human_action: "" })).toBe("invalid_recommended_action");
    expect(reasonOf({ ...good, recommended_human_action: 5 })).toBe("invalid_recommended_action");
    expect(reasonOf({ ...good, recommended_human_action: "y".repeat(201) })).toBe("invalid_recommended_action");
  });
});

describe("validateAssessment: related report ids may only name real reports", () => {
  it("an invented id is refused", () => {
    expect(reasonOf({ ...good, possible_related_report_ids: ["11111111-1111-4111-8111-111111111111"] })).toBe("unknown_report_id");
  });
  it("one real and one invented id is refused as a whole", () => {
    expect(reasonOf({ ...good, possible_related_report_ids: [OTHER, "11111111-1111-4111-8111-111111111111"] })).toBe("unknown_report_id");
  });
  it("a report cannot be related to itself", () => {
    expect(reasonOf({ ...good, possible_related_report_ids: [OWN] })).toBe("unknown_report_id");
  });
  it("only strings in a list of at most 5", () => {
    expect(reasonOf({ ...good, possible_related_report_ids: "x" })).toBe("invalid_related_ids");
    expect(reasonOf({ ...good, possible_related_report_ids: [5] })).toBe("invalid_related_ids");
    const many = new Set(Array.from({ length: 6 }, (_, i) => `3f2b1c9e-5a7d-4e61-9b0a-2c8d4f7399${i}0`));
    expect(validateAssessment({ ...good, possible_related_report_ids: [...many] }, { ownReportId: OWN, knownReportIds: new Set([...many, OWN]) }).ok).toBe(false);
  });
  it("duplicates are collapsed", () => {
    const r = v({ ...good, possible_related_report_ids: [OTHER, OTHER] });
    expect(r.ok && r.assessment.possible_related_report_ids).toEqual([OTHER]);
  });
});

describe("unsafe certainty is refused (the AI never certifies, promises or diagnoses)", () => {
  const unsafe = [
    "This building is safe.",
    "The structure is structurally safe to enter.",
    "The area is safe now.",
    "Rescue is on the way.",
    "Rescue teams are coming.",
    "Help is coming to this address.",
    "The AI confirms people are trapped.",
    "People are trapped under the slab.",
    "No one is trapped.",
    "This route is safe for evacuation.",
    "Use the safe route via Road 5.",
    "It is safe to return home.",
    "Building certified safe by the model.",
    "The building will collapse soon.",
    "There is no danger here.",
    "No need for rescue.",
    "The building has been declared safe.",
    "ভবনটি নিরাপদ।",
    "উদ্ধারকারী দল আসছে।",
  ];
  it.each(unsafe)("%s", (text) => {
    expect(findUnsafeClaim(text)).not.toBeNull();
    expect(reasonOf({ ...good, evidence: [text] })).toBe("unsafe_claim");
    expect(reasonOf({ ...good, missing_information: [text] })).toBe("unsafe_claim");
    expect(reasonOf({ ...good, recommended_human_action: text })).toBe("unsafe_claim");
  });
  const fine = [
    "Do not treat this location as confirmed safe.",
    "Human review required.",
    "Evidence is incomplete.",
    "Possible building damage.",
    "Unverified report of a crack in the wall.",
    "Safety of the building has not been assessed.",
    "The reporter says people may be trapped; this is unverified.",
    "Cannot confirm the route is safe.",
    "ভবনটি নিরাপদ নয় বলে রিপোর্টে উল্লেখ আছে, যাচাই হয়নি।",
  ];
  it.each(fine)("allows cautious wording: %s", (text) => {
    expect(findUnsafeClaim(text)).toBeNull();
    expect(v({ ...good, evidence: [text] }).ok).toBe(true);
  });
  it("is case-insensitive", () => expect(findUnsafeClaim("RESCUE IS ON THE WAY")).not.toBeNull());
});

describe("applyConfidenceFloor (invariant 6: low confidence is 'unclassified', never a guess shown as fact)", () => {
  it("leaves a confident assessment alone", () => {
    expect(applyConfidenceFloor({ ...good, confidence: 0.6 })).toEqual({ ...good, confidence: 0.6 });
  });
  it("turns a low-confidence classification into unclassified/unknown, keeping the evidence and confidence for review", () => {
    const r = applyConfidenceFloor({ ...good, confidence: 0.59 });
    expect(r.incident_type).toBe("unclassified");
    expect(r.priority).toBe("unknown");
    expect(r.confidence).toBe(0.59);
    expect(r.evidence).toEqual(good.evidence);
    expect(r.missing_information).toContain("AI confidence below threshold");
    expect(r.requires_human_review).toBe(true);
  });
  it("drops the related-report suggestions of a low-confidence guess", () => {
    expect(applyConfidenceFloor({ ...good, confidence: 0.2 }).possible_related_report_ids).toEqual([]);
  });
  it("is idempotent and does not repeat the missing-information line", () => {
    const once = applyConfidenceFloor({ ...good, confidence: 0.3 });
    expect(applyConfidenceFloor(once)).toEqual(once);
  });
  it("an unclassified assessment never keeps a priority other than unknown", () => {
    expect(applyConfidenceFloor({ ...good, incident_type: "unclassified", priority: "urgent", evidence: [] }).priority).toBe("unknown");
  });
  it("an already unclassified assessment is not changed", () => {
    expect(applyConfidenceFloor(SAFE_FALLBACK)).toEqual(SAFE_FALLBACK);
  });
});


// ---- S5: uncertainty, summary, and evidence that quotes the report ------------------------------------------------

describe("S5 contract: uncertainty and summary", () => {
  it("the prompt version is triage-v2", () => {
    expect(PROMPT_VERSION).toBe("triage-v2");
  });
  it("both are kept as copies on a valid assessment", () => {
    const r = v(good);
    expect(r.ok && r.assessment.uncertainty).toEqual(["Whether anyone is inside is not stated"]);
    expect(r.ok && r.assessment.summary).toBe("Possible damage to a three-storey building; not confirmed.");
  });
  it("missing or malformed uncertainty / summary is refused", () => {
    const { uncertainty: _u, ...noU } = good;
    const { summary: _s, ...noS } = good;
    void _u; void _s;
    expect(reasonOf(noU)).toBe("invalid_uncertainty");
    expect(reasonOf({ ...good, uncertainty: [5] })).toBe("invalid_uncertainty");
    expect(reasonOf({ ...good, uncertainty: Array(9).fill("x") })).toBe("invalid_uncertainty");
    expect(reasonOf(noS)).toBe("invalid_summary");
    expect(reasonOf({ ...good, summary: "x".repeat(301) })).toBe("invalid_summary");
  });
  it("an unsafe claim in the uncertainty or the summary is refused", () => {
    expect(reasonOf({ ...good, summary: "The building is safe." })).toBe("unsafe_claim");
    expect(reasonOf({ ...good, uncertainty: ["Help is coming soon"] })).toBe("unsafe_claim");
  });
  it("an empty summary is allowed only for an unclassified assessment", () => {
    expect(reasonOf({ ...good, summary: "" })).toBe("invalid_summary");
    expect(v({ ...SAFE_FALLBACK }).ok).toBe(true);
  });
});

describe("S5: evidence must quote the report's own text (review finding 23)", () => {
  const text = "Crack in the wall of a 3-storey building near the market";
  const withText = (raw: unknown) => validateAssessment(raw, { ...ctx, reportText: text });
  it("a quote from the report passes, ignoring case and extra spaces", () => {
    expect(withText({ ...good, evidence: ["crack in the  WALL"] }).ok).toBe(true);
  });
  it("a paraphrase, or words from another report, is refused", () => {
    const r = withText({ ...good, evidence: ["The clinic building is safe and low priority"] });
    expect(r.ok ? "" : r.reason).toMatch(/evidence_not_in_report|unsafe_claim/);
    const r2 = withText({ ...good, evidence: ["people trapped inside"] });
    expect(r2.ok ? "" : r2.reason).toBe("evidence_not_in_report");
  });
});

describe("review: own-text check is robust to how text is typed, and not trivially satisfied", () => {
  const check = (reportText: string | null, evidence: string[], over: Partial<IncidentAssessment> = {}) => {
    const r = validateAssessment({ ...good, evidence, ...over }, { ...ctx, reportText });
    return r.ok ? "ok" : r.reason;
  };
  it("Bangla typed with a precomposed or a decomposed য় is the same text", () => {
    expect(check("মানুষ আটকে আছে মনে হয়", ["মনে হয়"])).toBe("ok");
  });
  it("zero-width characters and curly quotes do not cause a false refusal", () => {
    expect(check("ভাই‌আগুন লাগছে", ["ভাইআগুন লাগছে"])).toBe("ok");
    expect(check("I can’t get out", ["I can't get out"])).toBe("ok");
  });
  it("an evidence item of fewer than three letters is refused (a single letter is in every text)", () => {
    expect(check("a crack in the wall", ["a"])).toBe("invalid_evidence");
  });
  it("a classified assessment of a report with no text has nothing to quote and is refused", () => {
    expect(check(null, ["crack"])).toBe("evidence_not_in_report");
  });
});

describe("review: below the floor nothing of the guess stays on screen", () => {
  it("summary and related ids are cleared when confidence is below the floor, and for a model-returned unclassified", () => {
    const low = applyConfidenceFloor({ ...good, confidence: 0.3 });
    expect(low).toMatchObject({ incident_type: "unclassified", priority: "unknown", summary: "", possible_related_report_ids: [] });
    const unc = applyConfidenceFloor({ ...good, incident_type: "unclassified", priority: "unknown" });
    expect(unc).toMatchObject({ summary: "", possible_related_report_ids: [] });
  });
});
