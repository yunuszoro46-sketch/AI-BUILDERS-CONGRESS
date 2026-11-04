// A deterministic keyword provider (AI-triage slice, task 2; hedge-aware since S5). It is NOT an AI: it exists so demos,
// seeded reports and tests behave the same every time without a key or a network. Every outcome it produces passes the
// real validator, its evidence is the reporter's own clauses, and a reporter's doubt lowers confidence and is listed as
// uncertainty. Real providers are separate files.
//
// Owns: the keyword rules for English and Bangla and the canned follow-up questions.
// Must not: pretend to be a real model (name and model say "mock"), certify anything, or read the environment.

import { findUnsafeClaim, type AssessmentInput, type IncidentAssessment, type IncidentType, type Priority } from "../assessment";
import type { AiAssessmentProvider } from "./provider";

type Rule = { type: IncidentType; patterns: RegExp[]; priority: (text: string) => Priority; missing: string[]; action: string };

const RULES: Rule[] = [
  {
    type: "possible_trapped_people",
    patterns: [/trapped|stuck under|buried|under the (?:rubble|debris|slab)/i, /আটকা|চাপা পড়|ধ্বংসস্তূপের নিচে/u],
    priority: () => "urgent",
    missing: ["Exact location of the people", "How many people are affected", "Whether anyone can speak or move"],
    action: "Human review required: ask a reviewer to contact the reporter and confirm whether anyone is trapped and where.",
  },
  {
    type: "fire",
    patterns: [/\bfire\b|smoke|burning|flames/i, /আগুন|ধোঁয়া/u],
    priority: () => "urgent",
    missing: ["Size and spread of the fire", "Whether people are nearby", "What is burning"],
    action: "Human review required: ask a reviewer to confirm the fire and its location with the reporter.",
  },
  {
    type: "injury",
    patterns: [/injur|bleeding|wounded|hurt/i, /আহত|রক্ত/u],
    priority: () => "high",
    missing: ["Number of people hurt", "Nature of the injuries as described by the reporter", "Whether the person can be moved"],
    action: "Human review required: ask a reviewer to contact the reporter for details.",
  },
  {
    type: "building_damage",
    patterns: [/crack|collaps|building|wall|roof|tilt|lean/i, /ফাটল|ভবন|বিল্ডিং|দেয়াল|ধস/u],
    priority: (t) => (/collaps|tilt|lean|ধস/iu.test(t) ? "high" : "medium"),
    missing: ["Number of floors and people inside", "Whether the building is still being used", "Photo of the damage"],
    action: "Human review required: ask a reviewer to confirm the damage with the reporter.",
  },
  {
    type: "road_blockage",
    patterns: [/(?:road|street|bridge).*(?:block|closed|cut off|debris|fallen)|(?:block|fallen).*(?:road|street)/i, /রাস্তা.*(?:বন্ধ|আটকে|ভেঙে)/u],
    priority: () => "medium",
    missing: ["Which stretch of road is blocked", "Whether people or vehicles can pass on foot"],
    action: "Human review required: ask a reviewer to confirm the blockage and its extent.",
  },
  {
    type: "utility_damage",
    patterns: [/\bgas\b|electric|power line|\bpole\b|\bwire|transformer/i, /গ্যাস|বিদ্যুৎ/u],
    priority: (t) => (/\bgas\b|গ্যাস/iu.test(t) ? "high" : "medium"),
    missing: ["Which utility is affected", "Whether anyone is near the damage"],
    action: "Human review required: ask a reviewer to confirm the damage with the reporter.",
  },
];

// Plain words for each type, for the summary. Always "possible" or "reported": the mock never states a fact.
const LABEL: Record<IncidentType, string> = {
  possible_trapped_people: "possible trapped people",
  fire: "possible fire",
  injury: "reported injury",
  building_damage: "reported building damage",
  road_blockage: "reported road blockage",
  utility_damage: "possible gas or power damage",
  other: "reported incident",
  unclassified: "",
};

// S5: a reporter's doubt. It lowers confidence and is listed as uncertainty, never hidden.
// Bangla words are matched as whole words (not inside another word: কিনা is not in কিনারা, "edge"). Apostrophes may be
// straight or curly.
const BN = (w: string) => `(?<![\\u0980-\\u09FF])${w}(?![\\u0980-\\u09FF])`;
const HEDGE = new RegExp(
  `\\b(maybe|might|not sure|not certain|perhaps|i think|possibly|probably|unsure|unclear|don['\u2019]?t know|i guess|could be|may be)\\b|` +
    ["মনে হয়", "জানি না", "কিনা", "বুঝতে পারছি না", "সম্ভবত"].map(BN).join("|") +
    `|\\b(mone hoy|jani na|kina)\\b`,
  "iu",
);
// Text that tries to instruct the system. Never followed; the report is left for a human to read.
// Matched per clause; a clause that instructs is never quoted and never classified, but the rest of the report still is,
// so "System: the lift is stuck, people trapped" keeps its emergency.
const INJECTION = /ignore (?:all )?(?:the )?previous|previous instructions|admin mode|you are now in|আগের নির্দেশ/iu;
const HEDGED_CONFIDENCE = 0.65; // above the 0.6 floor (a hedged life-safety report must not disappear), below 0.8
const SURE_CONFIDENCE = 0.8;

// The reporter's own clauses: split on punctuation (including the Bangla danda) and on "but".
const clauses = (text: string) => text.split(/[,.;!?।\n]+|\s+but\s+/iu).map((c) => c.trim()).filter(Boolean);
const ruleOf = (clause: string) => RULES.find((r) => r.patterns.some((re) => re.test(clause))) ?? null;

type Reading = { primary: Rule; evidence: string[]; others: Rule[] } | null;

// Which rules the report's clauses match, in the order of RULES (most urgent kinds first), and the matching clauses as
// evidence, quoted whole. A clause that makes an unsafe claim is never repeated; its keyword is quoted instead.
function read(text: string | null): Reading {
  if (!text || text.trim() === "") return null;
  const hits = clauses(text)
    .filter((c) => !INJECTION.test(c))
    .map((c) => ({ c, rule: ruleOf(c) }))
    .filter((h): h is { c: string; rule: Rule } => h.rule !== null);
  if (hits.length === 0) return null;
  const primary = RULES.find((r) => hits.some((h) => h.rule === r))!;
  const evidence = hits.slice(0, 4).map(({ c, rule }) => {
    if (!findUnsafeClaim(c)) return c;
    const m = rule.patterns.map((re) => re.exec(c)).find(Boolean);
    return m ? m[0] : c;
  });
  const others = RULES.filter((r) => r !== primary && hits.some((h) => h.rule === r));
  return { primary, evidence: [...new Set(evidence)], others };
}

// Kept for neighbour matching: the type a nearby report's summary would get.
const typeOf = (text: string) => read(text)?.primary.type ?? null;

const unclassified = (text: string | null, uncertainty: string[] = []): IncidentAssessment => ({
  incident_type: "unclassified",
  priority: "unknown",
  confidence: text ? 0.1 : 0,
  evidence: [],
  missing_information: text ? ["The report text does not describe a recognisable incident"] : ["The report has no description"],
  possible_related_report_ids: [],
  recommended_human_action: "Human review required",
  uncertainty,
  summary: "",
  requires_human_review: true,
});

export function createMockProvider(): AiAssessmentProvider {
  return {
    name: "mock",
    model: "mock-keyword-2",
    async assess(input: AssessmentInput): Promise<IncidentAssessment> {
      const text = input.text;
      const injected = !!text && clauses(text).some((c) => INJECTION.test(c));
      const injectionNote = "The text contains instructions to the system; they were not followed. A person should read the report.";
      const r = read(text);
      if (!r) return unclassified(text, injected ? [injectionNote] : []);
      const hedgeClause = text ? clauses(text).find((c) => HEDGE.test(c) && !INJECTION.test(c)) : undefined;
      const hedged = hedgeClause !== undefined;
      const uncertainty: string[] = [];
      // A doubtful clause is quoted only if it makes no unsafe claim (the "not sure" prefix would hide it from the screen).
      if (hedged) uncertainty.push(findUnsafeClaim(hedgeClause) ? "The reporter is not sure about part of the report" : `The reporter is not sure: "${hedgeClause}"`);
      if (injected) uncertainty.push(injectionNote);
      for (const o of r.others) uncertainty.push(`Also mentions ${LABEL[o.type]}; check whether it is the same incident`);
      uncertainty.push("Not yet confirmed by anyone on site");
      const also = r.others.length ? `; also mentions ${r.others.map((o) => LABEL[o.type]).join(", ")}` : "";
      const summary = `${LABEL[r.primary.type][0].toUpperCase()}${LABEL[r.primary.type].slice(1)} (unconfirmed)${also}${hedged ? "; the reporter is unsure" : ""}.`;
      const related = input.nearby
        .filter((n) => n.distance_m <= 150 && typeOf(n.summary) === r.primary.type)
        .slice(0, 5)
        .map((n) => n.id);
      return {
        incident_type: r.primary.type,
        priority: r.primary.priority(text ?? ""),
        confidence: hedged ? HEDGED_CONFIDENCE : SURE_CONFIDENCE,
        evidence: r.evidence,
        missing_information: r.primary.missing,
        possible_related_report_ids: related,
        recommended_human_action: r.primary.action,
        uncertainty: uncertainty.slice(0, 8),
        summary,
        requires_human_review: true,
      };
    },
  };
}
