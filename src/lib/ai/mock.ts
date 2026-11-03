// A deterministic keyword provider (AI-triage slice, task 2). It is NOT an AI: it exists so demos, seeded reports and
// tests behave the same every time without a key or a network. Every outcome it produces passes the real validator,
// and its evidence only repeats words the reporter used. Real providers are separate files.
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

const WINDOW = 25; // code points of the reporter's own words kept on each side of a keyword

type Match = { rule: Rule; snippet: string };

function classify(text: string | null): Match | null {
  if (!text || text.trim() === "") return null;
  for (const rule of RULES) {
    for (const re of rule.patterns) {
      const m = re.exec(text);
      if (!m) continue;
      const chars = [...text];
      const before = [...text.slice(0, m.index)].length;
      const word = [...m[0]].length;
      // A window of the reporter's own words around the keyword, trimmed back to whole words so it never starts or ends
      // in the middle of a word (which breaks Bangla vowel signs).
      let from = Math.max(0, before - WINDOW);
      let to = Math.min(chars.length, before + word + WINDOW);
      if (from > 0 && !/\s/.test(chars[from - 1])) while (from < before && !/\s/.test(chars[from - 1])) from++;
      if (to < chars.length && !/\s/.test(chars[to])) while (to > before + word && !/\s/.test(chars[to])) to--;
      let snippet = chars.slice(from, to).join("").trim();
      // Never repeat a reassuring or certain phrase from the reporter, only the keyword. The whole text is checked, not
      // just the window, because a window can cut a word in half and hide the phrase.
      if (findUnsafeClaim(text) || findUnsafeClaim(snippet)) snippet = m[0];
      return { rule, snippet };
    }
  }
  return null;
}

export function createMockProvider(): AiAssessmentProvider {
  return {
    name: "mock",
    model: "mock-keyword-1",
    async assess(input: AssessmentInput): Promise<IncidentAssessment> {
      const hit = classify(input.text);
      if (!hit) {
        return {
          incident_type: "unclassified",
          priority: "unknown",
          confidence: input.text ? 0.1 : 0,
          evidence: [],
          missing_information: input.text ? ["The report text does not describe a recognisable incident"] : ["The report has no description"],
          possible_related_report_ids: [],
          recommended_human_action: "Human review required",
          requires_human_review: true,
        };
      }
      const related = input.nearby
        .filter((n) => n.distance_m <= 150 && classify(n.summary)?.rule.type === hit.rule.type)
        .slice(0, 5)
        .map((n) => n.id);
      return {
        incident_type: hit.rule.type,
        priority: hit.rule.priority(input.text ?? ""),
        confidence: 0.8,
        evidence: [`Report says: ${hit.snippet}.`],
        missing_information: hit.rule.missing,
        possible_related_report_ids: related,
        recommended_human_action: hit.rule.action,
        requires_human_review: true,
      };
    },
  };
}
