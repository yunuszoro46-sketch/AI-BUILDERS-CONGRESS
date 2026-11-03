// Every survivor-facing string lives here. Chip text is exact (plan section 4, "State machine
// contract"); do not paraphrase. The Bangla text is the initial approved product copy;
// independent Bangla usability review is still pending.

import { ISO_WITH_ZONE } from "./validate";

export type Lang = "bn" | "en";

// One chip per lifecycle state (see state.ts).
export const CHIP_STATES = ["saved", "gateway", "acknowledged", "confirmed", "cleared"] as const;
export type ChipState = (typeof CHIP_STATES)[number];

const TIME_PLACEHOLDER = "HH:MM";

const CHIP_TEXT: Record<Lang, Record<ChipState, string>> = {
  en: {
    saved: "Saved on this phone. Waiting for connection.",
    gateway: `Received by ward gateway at ${TIME_PLACEHOLDER}.`,
    acknowledged: "A responder has seen this.",
    confirmed: "Confirmed by a verifier.",
    cleared: "Marked cleared by a verifier. Area safety is not guaranteed.",
  },
  bn: {
    saved: "এই ফোনে সংরক্ষিত আছে। সংযোগের অপেক্ষায়।",
    gateway: `${TIME_PLACEHOLDER}-এ ওয়ার্ড গেটওয়ে রিপোর্টটি পেয়েছে।`,
    acknowledged: "একজন উদ্ধারকর্মী এই রিপোর্টটি দেখেছেন।",
    confirmed: "একজন যাচাইকারী বিপদের রিপোর্টটি নিশ্চিত করেছেন।",
    cleared: "একজন যাচাইকারী বিপদ কেটে গেছে বলে চিহ্নিত করেছেন। এলাকাটি নিরাপদ—এমন নিশ্চয়তা নেই।",
  },
};

// ISO-8601 with a UTC marker or numeric offset. A timestamp with neither would be read in the
// device's own timezone, which is wrong on a phone with a bad clock or timezone.

const DHAKA_HH_MM = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function receiptHhMm(receivedAt: string | undefined): string | null {
  if (typeof receivedAt !== "string" || !ISO_WITH_ZONE.test(receivedAt)) return null;
  const ms = Date.parse(receivedAt);
  if (Number.isNaN(ms)) return null;
  const parts = DHAKA_HH_MM.formatToParts(ms);
  const hour = parts.find((p) => p.type === "hour")?.value;
  const minute = parts.find((p) => p.type === "minute")?.value;
  return hour && minute ? `${hour}:${minute}` : null;
}

// `receivedAt` is the gateway's recorded `received_at` for this report (ISO-8601 with Z or an
// offset), shown as HH:MM in Asia/Dhaka time. It is never the current time or render time.
// Only the `gateway` chip uses it. With no valid receipt time the gateway chip is null and a
// time is never invented; the caller must not show a gateway chip without a recorded receipt.
//
// The phone shows the `cleared` chip only after a validated update; until then it keeps its
// last-known state. Deciding that is the caller's job, not this function's.
export function chipText(state: ChipState, lang: Lang, receivedAt?: string): string | null {
  // Values come from storage and the network at runtime; an unknown one gives null, never a throw
  // and never another language.
  if (lang !== "bn" && lang !== "en") return null;
  if (!(CHIP_STATES as readonly unknown[]).includes(state)) return null;
  const text = CHIP_TEXT[lang][state];
  if (state !== "gateway") return text;
  const time = receiptHhMm(receivedAt);
  return time === null ? null : text.replace(TIME_PLACEHOLDER, time);
}

// ---- UI labels (T04 onward) -------------------------------------------------------------
// Bangla for these is not yet approved copy. Keys in UI_PENDING_BANGLA show English in both
// languages until T12 supplies and signs off the Bangla; the pending list is explicit on purpose.

type UiEntry = { en: string; bn: string | null };

const UI: Record<string, UiEntry> = {
  nav_incidents: { en: "Incidents", bn: null },
  nav_map: { en: "Map", bn: null },
  nav_report: { en: "Report", bn: null },
  low_accuracy: { en: "Location is approximate: about ±{m} m. The circle shows the uncertainty.", bn: null },
  no_fix: { en: "No location yet. Long-press the map to place a pin where you are.", bn: null },
  manual_pin: { en: "Pin placed by hand", bn: null },
  manual_pin_hint: { en: "Long-press the map to move the pin.", bn: null },
  clear_pin: { en: "Remove pin", bn: null },
  locating: { en: "Finding your location…", bn: null },
  map_built: { en: "Map built {date}", bn: null },
  // Responder screens (browser demo). Plain, hedged wording: an AI suggestion is never shown as fact.
  report_title: { en: "Report an incident", bn: null },
  report_intro: { en: "Describe what you see. The report is saved at the ward gateway, and an AI suggestion is added for a human responder to review.", bn: null },
  report_note: { en: "What happened? (up to 140 characters)", bn: null },
  report_situation: { en: "What best describes it?", bn: null },
  report_people: { en: "How many people are affected?", bn: null },
  report_where: { en: "Where", bn: null },
  report_use_location: { en: "Use my location", bn: null },
  report_location_manual: { en: "Location entered by hand (ward centre until changed).", bn: null },
  report_location_gnss: { en: "Location from this device, about ±{m} m.", bn: null },
  report_submit: { en: "Save report", bn: null },
  report_submitting: { en: "Saving…", bn: null },
  report_failed: { en: "Not saved yet: the gateway could not be reached. Nothing has changed. Try again; it is the same report.", bn: null },
  report_refused: { en: "The gateway refused this report: {reason}", bn: null },
  report_saved_title: { en: "Report saved", bn: null },
  report_another: { en: "Report another incident", bn: null },
  see_incidents: { en: "See all incidents", bn: null },
  incidents_title: { en: "Incidents", bn: null },
  incidents_empty: { en: "No reports yet. No reports does not mean an area is clear.", bn: null },
  incidents_stale: { en: "Could not refresh. Showing the list from {time}.", bn: null },
  incidents_select: { en: "Select an incident to see the AI assessment and the report.", bn: null },
  detail_close: { en: "Close", bn: null },
  unverified: { en: "Unverified report", bn: null },
  received_ago: { en: "Received {age}", bn: null },
  age_now: { en: "just now", bn: null },
  age_minutes: { en: "{n} min ago", bn: null },
  age_hours: { en: "{n} h ago", bn: null },
  age_days: { en: "{n} d ago", bn: null },
  ai_advisory: { en: "AI suggestion, not a decision. It may be wrong.", bn: null },
  human_review_required: { en: "A human responder must review this.", bn: null },
  ai_unavailable: { en: "AI assessment unavailable ({reason}). A responder must read this report directly.", bn: null },
  ai_not_run: { en: "No AI assessment has been stored for this report.", bn: null },
  ai_confidence: { en: "AI confidence {pct}% (the AI's own estimate, not a probability that it is right)", bn: null },
  ai_provider: { en: "Made by {provider} ({model})", bn: null },
  ai_mock_note: { en: "Test assessment from a simple keyword rule, not a real AI model.", bn: null },
  section_evidence: { en: "Evidence in the report", bn: null },
  section_missing: { en: "Missing information", bn: null },
  section_action: { en: "Suggested human action", bn: null },
  section_related: { en: "Possibly related reports (not merged)", bn: null },
  section_report: { en: "The report", bn: null },
  none_listed: { en: "None listed", bn: null },
  field_situation: { en: "Situation", bn: null },
  field_people: { en: "People", bn: null },
  field_note: { en: "Note", bn: null },
  field_where: { en: "Position", bn: null },
  field_hazard: { en: "Hazard", bn: null },
  kind_sos: { en: "Incident report", bn: null },
  kind_hazard: { en: "Road hazard", bn: null },
  priority_urgent: { en: "Urgent", bn: null },
  priority_high: { en: "High", bn: null },
  priority_medium: { en: "Medium", bn: null },
  priority_low: { en: "Low", bn: null },
  priority_unknown: { en: "Priority unknown", bn: null },
  type_building_damage: { en: "Building damage", bn: null },
  type_road_blockage: { en: "Road blockage", bn: null },
  type_fire: { en: "Fire", bn: null },
  type_injury: { en: "Injury", bn: null },
  type_possible_trapped_people: { en: "Possible trapped people", bn: null },
  type_utility_damage: { en: "Utility damage", bn: null },
  type_other: { en: "Other", bn: null },
  type_unclassified: { en: "Unclassified", bn: null },
  not_assessed: { en: "Not assessed", bn: null },
  location_denied: { en: "Location permission was refused. Long-press the map to place a pin.", bn: null },
};

export const UI_KEYS = Object.keys(UI) as (keyof typeof UI)[];
export type UiKey = (typeof UI_KEYS)[number];
export const UI_PENDING_BANGLA: string[] = UI_KEYS.filter((k) => UI[k].bn === null);

export function uiText(key: UiKey, lang: Lang, vars: Record<string, string | number> = {}): string | null {
  if (lang !== "bn" && lang !== "en") return null;
  const entry = Object.hasOwn(UI, key) ? UI[key] : undefined;
  if (!entry) return null;
  const text = lang === "bn" && entry.bn !== null ? entry.bn : entry.en;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}
