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
  // AI-3b (4 Nov 2026): the assessment runs after the report is saved.
  ai_pending: { en: "AI assessment is being prepared. The report below can be read now; it does not need to wait.", bn: null },
  rp_ai_pending: { en: "Report saved. The automated assessment is being prepared.", bn: null },
  rp_ai_ok: { en: "Assessment available for human review.", bn: null },
  rp_ai_unclassified: { en: "Report saved. The automated assessment could not classify it, so it is marked unclassified for a responder to read.", bn: null },
  rp_ai_unavailable: { en: "Report saved, but the automated assessment is unavailable. Responders can still read the report itself.", bn: null },
  rp_ai_slow: { en: "The assessment is taking longer than usual. Your report is saved and responders can already see it.", bn: null },
  rp_ai_check_failed: { en: "Could not check the assessment just now. Your report is saved.", bn: null },
  rp_ai_advisory: { en: "Any automated assessment is advisory only and must be reviewed by a responder.", bn: null },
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
  // Responder workspace and report form (design-system rewrite, 3 Nov 2026)
  ws_title: { en: "Incident workspace", bn: null },
  ws_unverified_banner: { en: "Everything here is unverified. AI suggestions help decide what to review first; a person confirms on the ground.", bn: null },
  map_loading: { en: "Loading map…", bn: null },
  map_stale: { en: "Reports could not be refreshed. Markers show the last list received.", bn: null },
  map_hazards_failed: { en: "Road hazards could not be loaded. Missing hazards on the map do not mean the roads are clear.", bn: null },
  feed_loading: { en: "Loading reports…", bn: null },
  feed_error: { en: "Could not load reports from the gateway. Check that it is running, then reload.", bn: null },
  queue_title: { en: "Review queue", bn: null },
  queue_count: { en: "{shown} of {total} reports shown", bn: null },
  queue_hint: { en: "Most urgent AI suggestion first, then newest. Select a report to open it.", bn: null },
  queue_filtered_empty: { en: "No reports match these filters. Hidden reports are not cleared; they are only filtered out.", bn: null },
  filters_title: { en: "Filters", bn: null },
  filters_clear: { en: "Clear filters", bn: null },
  filters_active: { en: "{n} active", bn: null },
  filter_priority: { en: "AI priority", bn: null },
  filter_type: { en: "Incident type", bn: null },
  filter_status: { en: "Status", bn: null },
  filter_confidence: { en: "AI confidence", bn: null },
  filter_location: { en: "Location", bn: null },
  filter_any_type: { en: "Any type", bn: null },
  status_all: { en: "Any status", bn: null },
  status_unreviewed: { en: "Not yet seen by a verifier", bn: null },
  status_reviewed: { en: "Seen by a verifier or later", bn: null },
  status_ai_unavailable: { en: "No AI assessment", bn: null },
  conf_any: { en: "Any confidence", bn: null },
  conf_min: { en: "At least {pct}%", bn: null },
  view_whole: { en: "Whole ward", bn: null },
  view_only: { en: "Only reports in the map view", bn: null },
  legend_title: { en: "Marker legend", bn: null },
  legend_note: { en: "Letter and colour show the AI's suggested priority. Unverified.", bn: null },
  legend_hazard_reported: { en: "Dashed line: road hazard reported, not verified", bn: null },
  legend_hazard_confirmed: { en: "Solid line: road hazard confirmed by a verifier", bn: null },
  legend_cluster: { en: "Number: several reports close together. Select to zoom.", bn: null },
  back_to_queue: { en: "Back to queue", bn: null },
  verification_required: { en: "Human verification required", bn: null },
  verification_note: { en: "Nothing on this screen confirms, clears or dispatches anything. Verification happens on the ground, by a person.", bn: null },
  state_received: { en: "Waiting for a verifier", bn: null },
  sec_what: { en: "What happened", bn: null },
  sec_where: { en: "Where", bn: null },
  sec_why: { en: "Why the AI suggested this", bn: null },
  sec_uncertain: { en: "What is uncertain", bn: null },
  sec_missing: { en: "What is missing", bn: null },
  sec_similar: { en: "Similar reports nearby", bn: null },
  sec_action: { en: "Suggested next step for a person", bn: null },
  sec_original: { en: "Original report", bn: null },
  sec_timeline: { en: "Timeline", bn: null },
  uncertain_text: { en: "The AI sees only the written report, not the scene. Its confidence is its own estimate and can be wrong. Low confidence means treat the type and priority as unknown.", bn: null },
  similar_none: { en: "No similar reports were listed. That does not mean there are none.", bn: null },
  similar_note: { en: "Suggestions only. Reports are never merged automatically.", bn: null },
  tl_device: { en: "Written on the reporter's device", bn: null },
  tl_gateway: { en: "Received by the ward gateway", bn: null },
  tl_ai: { en: "AI assessment made", bn: null },
  tl_ai_none: { en: "No AI assessment stored", bn: null },
  copy_link: { en: "Copy link to this report", bn: null },
  link_copied: { en: "Link copied", bn: null },
  report_id_label: { en: "Report ID", bn: null },
  hazard_line_note: { en: "Road hazard reports are drawn on the map as lines.", bn: null },
  rp_privacy: { en: "Do not write names or phone numbers. The text is read by an automated assistant and by responders.", bn: null },
  rp_not_dispatch: { en: "This report is information for responders. It does not dispatch anyone. If someone is in immediate danger, call 999.", bn: null },
  rp_what: { en: "What do you see?", bn: null },
  rp_what_hint: { en: "Bangla, English or both. Short and factual: what happened, how many people, any danger you can see. Up to 140 characters.", bn: null },
  rp_category: { en: "Type of incident, if you know", bn: null },
  rp_language: { en: "Language you are writing in", bn: null },
  rp_where_hint: { en: "Tap the map where the incident is, use your location, or move the map (arrow keys work) and pin its centre.", bn: null },
  rp_where_missing: { en: "Choose a location on the map first.", bn: null },
  rp_where_manual: { en: "Chosen on the map. Accuracy is the position you tapped.", bn: null },
  rp_saving: { en: "Saving your report…", bn: null },
  // AI-4 (4 Nov 2026): web wording for the report screen (the phone chips stay as they are).
  rp_saved_at: { en: "Saved on the QuakeShield server at {time}.", bn: null },
  rp_failed: { en: "Not saved yet: the server could not be reached. Try again; it is the same report and will not be counted twice.", bn: null },
  rp_refused: { en: "The server could not accept this report: {reason}", bn: null },
  rp_pin_centre: { en: "Pin the centre of the map", bn: null },
  rp_assessing: { en: "Report saved. Reading it with the AI assistant…", bn: null },
  rp_done_title: { en: "Your report is saved", bn: null },
  rp_done_next: { en: "Responders can now see it. A person will review it; this does not dispatch anyone and no time of arrival is promised.", bn: null },
  rp_open_incident: { en: "Open this report in the workspace", bn: null },
  rp_what_required: { en: "Describe what you see, or choose a type of incident.", bn: null },
  cat_unknown: { en: "Not sure", bn: null },
  cat_trapped: { en: "People may be trapped", bn: null },
  cat_injured: { en: "Someone is injured", bn: null },
  cat_fire: { en: "Fire or smoke", bn: null },
  cat_medical: { en: "Medical emergency", bn: null },
  cat_other: { en: "Building damage or other", bn: null },
  lang_en: { en: "English", bn: null },
  lang_bn: { en: "Bangla", bn: null },
  location_denied: { en: "Location permission was refused. Long-press the map to place a pin.", bn: null },
  // Sign in (S1, plan v7). For coordinators and field responders only; citizens never need an account.
  lg_title: { en: "Sign in", bn: null },
  lg_intro: { en: "For coordinators and field responders of an authorised organisation. To report an emergency you do not need an account.", bn: null },
  lg_report_link: { en: "Report an incident instead", bn: null },
  lg_username: { en: "Username", bn: null },
  lg_password: { en: "Password", bn: null },
  lg_submit: { en: "Sign in", bn: null },
  lg_signing_in: { en: "Signing in…", bn: null },
  lg_invalid: { en: "That username and password do not match an active account.", bn: null },
  lg_backoff: { en: "Too many attempts. Wait {s} seconds, then try again.", bn: null },
  lg_failed: { en: "Could not reach the server. Nothing has changed; try again.", bn: null },
  lg_signed_in: { en: "Signed in as {user}", bn: null },
  lg_role_coordinator: { en: "Coordinator", bn: null },
  lg_role_field_responder: { en: "Field responder", bn: null },
  lg_team: { en: "Team: {team}", bn: null },
  lg_simulated: { en: "Demonstration account: the organisation and teams are simulated.", bn: null },
  lg_open_workspace: { en: "Open the incident workspace", bn: null },
  lg_field_later: { en: "Your team's missions will be listed here once missions exist.", bn: null },
  lg_sign_out: { en: "Sign out", bn: null },
  // Coordinator incidents page (S2, plan v7). Minimal; S8 turns it into the map-first command view.
  op_title: { en: "Incidents", bn: null },
  op_account: { en: "Account and sign out", bn: null },
  op_sign_in: { en: "Sign in as a coordinator to see incidents.", bn: null },
  op_forbidden: { en: "Only coordinators can see incidents.", bn: null },
  op_empty: { en: "No incidents yet. Reports appear here as incidents as soon as they are saved.", bn: null },
  op_pick: { en: "Choose an incident from the list.", bn: null },
  op_reports: { en: "Reports in this incident ({n})", bn: null },
  op_reopened: { en: "Reopened by a new report", bn: null },
  op_priority_none: { en: "No priority set by a coordinator", bn: null },
  op_ai: { en: "AI suggestion (advisory): {type}, {priority}, confidence {pct}%", bn: null },
  op_ai_pending: { en: "AI assessment not ready yet", bn: null },
  op_ai_unavailable: { en: "AI assessment unavailable ({reason}); read the report itself", bn: null },
  op_unlink: { en: "Move to a new incident", bn: null },
  op_link_label: { en: "Bring a report from another incident into this one", bn: null },
  op_link_choose: { en: "Choose a report…", bn: null },
  op_link: { en: "Link report", bn: null },
  op_verify: { en: "Verify", bn: null },
  op_verify_what: { en: "What did you verify?", bn: null },
  op_verify_how: { en: "How did you verify it?", bn: null },
  op_dismiss: { en: "Dismiss", bn: null },
  op_dismiss_reason: { en: "Reason for dismissing", bn: null },
  op_resolve: { en: "Mark resolved", bn: null },
  op_close: { en: "Close", bn: null },
  op_priority: { en: "Coordinator priority", bn: null },
  op_timeline: { en: "History", bn: null },
  op_conflict: { en: "Someone changed this incident since you opened it. It has been reloaded; check and try again.", bn: null },
  op_failed: { en: "That did not work: {reason}", bn: null },
  op_system: { en: "System", bn: null },
  op_citizen: { en: "Citizen report", bn: null },
  op_status_open: { en: "Open", bn: null },
  op_status_verified: { en: "Verified", bn: null },
  op_status_dismissed: { en: "Dismissed", bn: null },
  op_status_in_response: { en: "In response", bn: null },
  op_status_resolved: { en: "Resolved", bn: null },
  op_status_closed: { en: "Closed", bn: null },
  op_status_merged: { en: "Merged", bn: null },
  op_ev_report_received: { en: "Report received", bn: null },
  op_ev_assessment_generated: { en: "AI assessment made", bn: null },
  op_ev_assessment_unavailable: { en: "AI assessment unavailable", bn: null },
  op_ev_incident_opened: { en: "Incident opened", bn: null },
  op_ev_report_linked_in: { en: "Report linked into this incident", bn: null },
  op_ev_report_linked_out: { en: "Report moved to another incident", bn: null },
  op_ev_merged: { en: "Merged into another incident", bn: null },
  op_ev_reopened: { en: "Reopened", bn: null },
  op_ev_verified: { en: "Verified", bn: null },
  op_ev_status_changed: { en: "Status changed", bn: null },
  op_ev_priority_set: { en: "Priority set", bn: null },
  // Earthquake feed page (W2, 3 Nov 2026). "Latest" and "updated", never "live" or "real-time".
  nav_quakes: { en: "Earthquakes", bn: null },
  qk_title: { en: "Recent earthquakes", bn: null },
  qk_list: { en: "List", bn: null },
  qk_map: { en: "Map", bn: null },
  qk_source: { en: "Source: {source} · updated {time}", bn: null },
  qk_scope: { en: "Magnitude 2.5 and above, last 14 days, worldwide", bn: null },
  qk_filter: { en: "Minimum magnitude", bn: null },
  qk_filter_all: { en: "All", bn: null },
  qk_stale: { en: "No connection to the earthquake feed. Showing the copy from {time} ({age}).", bn: null },
  qk_none_yet: { en: "No earthquake data on this device yet. Connect to the internet to load the latest list.", bn: null },
  qk_none_match: { en: "No earthquakes of magnitude {mag} or above in this feed.", bn: null },
  qk_loading: { en: "Loading the latest earthquakes…", bn: null },
  qk_depth: { en: "Depth {km} km", bn: null },
  qk_place_unknown: { en: "Location not given by the source", bn: null },
  qk_open_source: { en: "Open on the USGS site", bn: null },
  qk_distance: { en: "{km} km from you", bn: null },
  qk_mag_legend: { en: "Circle size and colour show magnitude", bn: null },
  qk_attribution: { en: "Earthquake data: USGS. Map outline: Natural Earth.", bn: null },
  // Two labels the prompt's list did not include but its "Use my location" tap and the magnitude badge need.
  qk_use_location: { en: "Use my location", bn: null },
  qk_location_denied: { en: "Location permission was refused, so distances are not shown.", bn: null },
  qk_mag_label: { en: "Magnitude {mag}", bn: null },
  // Earthquake detail and statistics (W3, 4 Nov 2026). Counts only; no forecast, no risk wording.
  qk_stats: { en: "Statistics", bn: null },
  qk_details: { en: "Details", bn: null },
  qd_back: { en: "Back to the earthquake list", bn: null },
  qd_heading: { en: "Magnitude {mag} earthquake", bn: null },
  qd_place: { en: "Location", bn: null },
  qd_time: { en: "Time", bn: null },
  qd_time_value: { en: "{dhaka} Dhaka time ({utc} UTC)", bn: null },
  qd_depth: { en: "Depth", bn: null },
  qd_depth_value: { en: "{km} km below the surface", bn: null },
  qd_coords: { en: "Coordinates", bn: null },
  qd_distance: { en: "Distance from you", bn: null },
  qd_distance_none: { en: "Not shown. Your location is used only if you choose to share it.", bn: null },
  qd_source: { en: "Source", bn: null },
  qd_source_value: { en: "{source}, copy updated {time} ({age})", bn: null },
  qd_source_link: { en: "Open this earthquake on the USGS site (opens in a new tab)", bn: null },
  qd_source_link_none: { en: "The source did not give a page for this earthquake.", bn: null },
  qd_unknown: { en: "Not given by the source", bn: null },
  qd_not_found_title: { en: "Not in this copy", bn: null },
  qd_not_found: { en: "This earthquake is not in the copy on this device. The copy covers magnitude 2.5 and above for the 14 days up to {time}.", bn: null },
  qd_map_label: { en: "Map showing where this earthquake happened. The same location is given above as text.", bn: null },
  st_title: { en: "Last 14 days", bn: null },
  st_summary: { en: "{total} earthquakes of magnitude 2.5 and above, worldwide, from {from} to {to} (Dhaka dates).", bn: null },
  st_empty: { en: "The copy from {time} has no earthquakes of magnitude 2.5 and above in these 14 days.", bn: null },
  st_by_day: { en: "Earthquakes per day", bn: null },
  st_by_band: { en: "Earthquakes by magnitude", bn: null },
  st_peak: { en: "Most in one day: {count} on {day}.", bn: null },
  st_table: { en: "Show the numbers as a table", bn: null },
  st_day: { en: "Day", bn: null },
  st_band: { en: "Magnitude", bn: null },
  st_count: { en: "Count", bn: null },
  st_note: { en: "Counts from the copy on this device. Not a forecast.", bn: null },
  st_partial: { en: "{day} is counted only up to {time}, when this copy was fetched.", bn: null },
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
