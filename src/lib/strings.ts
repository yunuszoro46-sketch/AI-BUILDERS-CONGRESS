// Every survivor-facing string lives here. Chip text is exact (plan section 4, "State machine
// contract"); do not paraphrase. The Bangla text is the initial approved product copy;
// independent Bangla usability review is still pending.

import { ISO_WITH_ZONE } from "./validate";

export type Lang = "bn" | "en";

// R1 (Plan v10, owner 7 Nov 2026): the product name. The repo and code identifiers keep "quakeshield".
export const APP_NAME = "Rokkha";
export const APP_NAME_BN = "রক্ষা";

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
  locating: { en: "Finding your location…", bn: null },
  map_built: { en: "Map built {date}", bn: null },
  // Responder screens (browser demo). Plain, hedged wording: an AI suggestion is never shown as fact.
  report_title: { en: "Report an emergency", bn: null },
  report_people: { en: "How many people are affected?", bn: null },
  report_where: { en: "Where", bn: null },
  report_use_location: { en: "Use my location", bn: null },
  report_location_gnss: { en: "Location from this device, about ±{m} m.", bn: null },
  report_submit: { en: "Save report", bn: null },
  report_another: { en: "Report another incident", bn: null },
  age_now: { en: "just now", bn: null },
  age_minutes: { en: "{n} min ago", bn: null },
  age_hours: { en: "{n} h ago", bn: null },
  age_days: { en: "{n} d ago", bn: null },
  ai_unavailable: { en: "AI assessment unavailable ({reason}). A responder must read this report directly.", bn: null },
  // Responder workspace and report form (design-system rewrite, 3 Nov 2026)
  map_loading: { en: "Loading map…", bn: null },
  map_stale: { en: "Reports could not be refreshed. Markers show the last list received.", bn: null },
  map_hazards_failed: { en: "Road hazards could not be loaded. Missing hazards on the map do not mean the roads are clear.", bn: null },
  report_id_label: { en: "Report ID", bn: null },
  rp_privacy: { en: "Do not write names or phone numbers. The text is read by an automated assistant and by responders.", bn: null },
  rp_what: { en: "What do you see?", bn: null },
  rp_what_hint: { en: "Bangla, English or both. Short and factual: what happened, how many people, any danger you can see. Up to 140 characters.", bn: null },
  rp_category: { en: "Type of incident, if you know", bn: null },
  rp_where_hint: { en: "Tap the map where the incident is, use your location, or move the map (arrow keys work) and pin its centre.", bn: null },
  rp_where_missing: { en: "Choose a location on the map first.", bn: null },
  rp_where_manual: { en: "Chosen on the map. Accuracy is the position you tapped.", bn: null },
  // S7 (SPEC §5, ADR 0003): the citizen's status lines. The report is saved on the phone first; a status moves on only
  // with the server's receipt (N4). The locked chip text above is not used on the web.
  cs_saved: { en: "Saved on this phone. It goes to the server when this page is open and you are online.", bn: null },
  cs_sending: { en: "Sending to the server…", bn: null },
  cs_received: { en: "Received by the Rokkha server at {time}. Not yet seen by a coordinator.", bn: null },
  cs_acknowledged: { en: "A coordinator has seen your report. This does not mean a team is on the way.", bn: null },
  cs_refused: { en: "The server could not accept this report: {reason}. It is still on this phone.", bn: null },
  rp_retry: { en: "Try again", bn: null },
  rp_999_title: { en: "In danger now? Call 999.", bn: null },
  rp_999_body: { en: "999 is Bangladesh's free National Emergency Service (police, fire service, ambulance). Rokkha does not call 999 for you and does not replace it.", bn: null },
  rp_999_call: { en: "Call 999", bn: null },
  rp_sos_title: { en: "Need help where you are?", bn: null },
  rp_sos_button: { en: "Report an emergency here", bn: null },
  rp_sos_consent: { en: "Tapping asks this browser for your location and adds it to this one report only. Nothing is shared until you tap.", bn: null },
  rp_sos_locating: { en: "Finding your location…", bn: null },
  rp_sos_no_location: { en: "Your location was not shared. You can still report: choose the place on the map below.", bn: null },
  rp_or_detail: { en: "Or describe what you see", bn: null },
  rp_location_consent: { en: "\"Use my location\" shares your location with this report only. You can tap the map instead.", bn: null },
  rp_mine_title: { en: "Your reports on this phone", bn: null },
  // S7.1 (shared phones): only a report the server has received can be removed from the phone.
  rp_remove: { en: "Remove from this phone", bn: null },
  rp_remove_confirm: { en: "Remove this report from this phone? The report will remain on the Rokkha server.", bn: null },
  rp_remove_yes: { en: "Remove", bn: null },
  rp_remove_no: { en: "Keep it", bn: null },
  rp_removed: { en: "Removed from this phone. The report is still on the Rokkha server.", bn: null },
  rp_remove_changed: { en: "This report could not be removed: it changed or is already gone from this phone. The list has been refreshed.", bn: null },
  rp_remove_failed: { en: "This phone's storage did not respond, so the report was not removed. It is still listed; try again.", bn: null },
  rp_mine_note: { en: "Only this phone can see this list. A report is information for coordinators; it does not dispatch anyone.", bn: null },
  rp_kept_note: { en: "Keep this page open until the status says received. Browsers can clear saved data, so if it matters, also call 999.", bn: null },
  rp_no_storage: { en: "This browser cannot save reports on this phone (storage is blocked). Please call 999.", bn: null },
  rp_situation_unknown: { en: "Emergency reported from here", bn: null },
  rp_pin_centre: { en: "Pin the centre of the map", bn: null },
  rp_what_required: { en: "Describe what you see, or choose a type of incident.", bn: null },
  cat_unknown: { en: "Not sure", bn: null },
  cat_trapped: { en: "People may be trapped", bn: null },
  cat_injured: { en: "Someone is injured", bn: null },
  cat_fire: { en: "Fire or smoke", bn: null },
  cat_medical: { en: "Medical emergency", bn: null },
  cat_other: { en: "Building damage or other", bn: null },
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
  lg_open_field: { en: "Open my team's missions", bn: null },
  lg_sign_out: { en: "Sign out", bn: null },
  // Coordinator incidents page (S2, plan v7). Minimal; S8 turns it into the map-first command view.
  op_title: { en: "Incidents", bn: null },
  op_account: { en: "Account and sign out", bn: null },
  // S8a: any area.
  op_area: { en: "Area", bn: null },
  op_area_map: { en: "Map of {area}", bn: null },
  // S8 part 1: the operations board.
  op_board_title: { en: "Operations board", bn: null },
  op_map_note: { en: "The lists beside the map show every incident, wherever it is.", bn: null },
  op_side_panel: { en: "Decisions and incidents", bn: null },
  op_simulated: { en: "SIMULATED", bn: null },
  op_p_urgent: { en: "Urgent", bn: null },
  op_p_high: { en: "High", bn: null },
  op_p_medium: { en: "Medium", bn: null },
  op_p_low: { en: "Low", bn: null },
  op_p_unknown: { en: "Unknown priority", bn: null },
  op_p_none: { en: "No priority yet", bn: null },
  op_ai_suggested: { en: "AI suggested", bn: null },
  op_location: { en: "Location (middle of its reports): {lat}, {lon}", bn: null },
  op_next_title: { en: "Do this next", bn: null },
  op_next_note: { en: "Decisions waiting for a coordinator, most urgent first, then longest waiting. Nothing here happens until you press a button.", bn: null },
  op_next_none: { en: "No decision is waiting right now.", bn: null },
  op_next_report_one: { en: "1 report", bn: null },
  op_next_reports: { en: "{n} reports", bn: null },
  op_next_source_one: { en: "1 source", bn: null },
  op_next_sources: { en: "{n} sources", bn: null },
  op_next_conflict: { en: "conflict on people count", bn: null },
  op_next_waiting: { en: "waiting {m} min", bn: null },
  op_next_waiting_h: { en: "waiting {h} h", bn: null },
  op_next_waiting_d: { en: "waiting {d} d", bn: null },
  op_next_ai: { en: "AI (advisory): confidence {pct}%; doubts: {doubts}", bn: null },
  op_next_ai_unavailable: { en: "AI (advisory): assessment unavailable; read the reports themselves.", bn: null },
  op_next_ai_pending: { en: "AI (advisory): not assessed yet.", bn: null },
  op_next_do_approve: { en: "Approve completion", bn: null },
  op_next_do_request: { en: "Request a team", bn: null },
  op_next_do_review: { en: "Review", bn: null },
  op_next_do_verify: { en: "Verify", bn: null },
  op_next_do_decide_suggestion: { en: "Decide the AI suggestion", bn: null },
  op_next_suggested: { en: "Suggested: nearest free team ({team})", bn: null },
  op_next_distance: { en: "{m} m in a straight line from its SIMULATED base near {base}", bn: null },
  op_simulated_base: { en: "SIMULATED base", bn: null },
  op_grid_no_reports: { en: "No reports does not mean no survivors.", bn: null },
  op_grid_team_on_site: { en: "team on site", bn: null },
  op_grid_assessed: { en: "assessed", bn: null },
  op_grid_summary: { en: "Report grid now: {reports} cells with reports (not field-assessed), {field} field-assessed; every other cell has no reports.", bn: null },
  op_ai_mark: { en: "AI", bn: null },
  op_legend_landmark_swatch: { en: "Aa", bn: null },
  op_legend_title: { en: "Map layers", bn: null },
  op_legend_grid: { en: "Report grid, 250 m: a number and time = reports, latest at (not field-assessed), \"team on site\" if a team is there; \"assessed\" and a time = a team submitted a field observation or a rescued count there; empty = no reports.", bn: null },
  op_legend_incidents: { en: "Incidents by priority: U urgent, H high, M medium, L low, ? unknown. \"AI\" under a marker or cluster = only the AI's suggestion, not a decision.", bn: null },
  op_legend_hazards: { en: "Road hazards (purple): dashed = reported, solid = confirmed by a coordinator. Tap one for its state and age.", bn: null },
  op_legend_missions: { en: "Teams (SIMULATED): at their incident with the mission's state; a ring = a team's SIMULATED base. Positions are not tracked.", bn: null },
  op_legend_landmarks: { en: "Landmarks from OpenStreetMap, in English and, where OSM has it, Bangla. Ghats appear when zoomed in.", bn: null },
  op_legend_grid_limit: { en: "A report counts in the cell it falls in; reports a few metres apart across a cell edge land in neighbouring cells.", bn: null },
  op_next_pending_sugg: { en: "AI (advisory) also has {n} open suggestion(s) for this incident, for example that another report is the same incident. Decide them in its details.", bn: null },
  op_next_no_free_team: { en: "No team is free right now. You can still choose one.", bn: null },
  op_next_brief: { en: "Check the reported location and report back.", bn: null },
  op_team_busy: { en: "on a mission", bn: null },
  op_cancel: { en: "Cancel", bn: null },
  // S8b (owner, 7 Nov 2026; invariant 7 as amended): the citizen sees the team. Bangla is engineer-written and awaits
  // review (NC5). "Help is coming" is never said in either language.
  tv_on_the_way: { en: "{team} is on the way", bn: "{team} পথে আছে" },
  tv_distance: { en: "about {m} m, about {min} min (estimate, straight line)", bn: "প্রায় {m} মিটার, প্রায় {min} মিনিট (আনুমানিক, সোজা দূরত্ব)" },
  tv_updated_s: { en: "updated {n} s ago", bn: "{n} সেকেন্ড আগে হালনাগাদ" },
  tv_updated_min: { en: "updated {n} min ago", bn: "{n} মিনিট আগে হালনাগাদ" },
  tv_stale: { en: "Last team update {n} min ago; it may be out of date", bn: "দলের শেষ হালনাগাদ {n} মিনিট আগে; এটি পুরোনো হতে পারে" },
  tv_arrived: { en: "{team} has arrived nearby.", bn: "{team} কাছাকাছি পৌঁছেছে।" },
  tv_complete: { en: "The team marked this rescue as complete.", bn: "দল এই উদ্ধারকাজ সম্পন্ন বলে চিহ্নিত করেছে।" },
  tv_stopped: { en: "The team's mission was stopped. Your report is still with the coordinators.", bn: "দলের মিশন বন্ধ করা হয়েছে। আপনার রিপোর্ট এখনও সমন্বয়কারীদের কাছে আছে।" },
  tv_simulated: { en: "SIMULATED team (demonstration)", bn: "সিমুলেটেড দল (প্রদর্শনী)" },
  tv_pos_gps: { en: "position from the team's phone", bn: "দলের ফোনের অবস্থান" },
  tv_pos_simulated: { en: "SIMULATED position", bn: "সিমুলেটেড অবস্থান" },
  tv_pos_base: { en: "from its SIMULATED base", bn: "সিমুলেটেড ঘাঁটি থেকে" },
  tv_signal: { en: "Signal the team", bn: "দলকে সংকেত দিন" },
  tv_signalling: { en: "Signalling: the screen flashes and the phone beeps while this page is open.", bn: "সংকেত চলছে: এই পেজ খোলা থাকলে স্ক্রিন জ্বলবে-নিভবে আর ফোন বিপ করবে।" },
  tv_signal_stop: { en: "Stop signalling", bn: "সংকেত থামান" },
  tv_signal_note: { en: "The team is told that you are signalling, with the place of your report.", bn: "দলকে জানানো হয় যে আপনি সংকেত দিচ্ছেন, আপনার রিপোর্টের জায়গাসহ।" },
  tv_team_dot: { en: "{team} · SIMULATED", bn: "{team} · সিমুলেটেড" },
  tv_your_pin: { en: "Your report", bn: "আপনার রিপোর্ট" },
  tv_signal_failed: { en: "The signal could not reach the server; the screen and sound still work here.", bn: "সংকেত সার্ভারে পৌঁছাতে পারেনি; স্ক্রিন আর শব্দ এখানে চালু আছে।" },
  // S8b: the field team (English, like the rest of /field)
  fd_signalling: { en: "The person is signalling. Their report's place: {lat}, {lon}", bn: null },
  fd_signal_age: { en: "Last signal {age}", bn: null },
  fd_person: { en: "Person: {m} m away (straight line, estimate)", bn: null },
  fd_gps: { en: "Share my position (GPS) while on the way", bn: null },
  fd_gps_note: { en: "Your position is shared only while this switch is on and the mission is on the way.", bn: null },
  fd_gps_failed: { en: "Location is not available on this phone. Use the SIMULATED movement for the demo.", bn: null },
  fd_demo_walk: { en: "SIMULATED movement (demo): walk the team along the streets", bn: null },
  fd_demo_note: { en: "For the demonstration only: the position is simulated and labelled so.", bn: null },
  fd_share_failed: { en: "The last position could not be shared. Check the connection; it tries again with the next one.", bn: null },
  fd_found: { en: "Found: how many people?", bn: null },
  fd_do_found: { en: "Found: report the count", bn: null },
  fd_do_found_1: { en: "Found: 1 person", bn: null },
  fd_do_found_n: { en: "Found: {n} people", bn: null },
  // UI pass (owner, 7 Nov 2026)
  op_mission_progress: { en: "Mission progress", bn: null },
  lu_loading: { en: "Loading…", bn: null },
  lu_failed_first: { en: "Could not load yet. Check the connection; this page keeps trying.", bn: null },
  lu_seconds: { en: "{n} s ago", bn: null },
  lu_minutes: { en: "{n} min ago", bn: null },
  lu_ok: { en: "Last update: {age}", bn: null },
  lu_failed: { en: "Could not refresh. Showing data from {age}; it may have changed.", bn: null },
  op_tabs: { en: "Board sections", bn: null },
  op_tab_map: { en: "Map", bn: null },
  op_tab_next: { en: "Do this next ({n})", bn: null },
  op_tab_list: { en: "Incidents ({n})", bn: null },
  op_tab_details: { en: "Details", bn: null },
  op_next_more_doubts: { en: "(+{n} more in the details)", bn: null },
  op_saving: { en: "Saving…", bn: null },
  rp_steps: { en: "Report progress", bn: null },
  rp_step_saved: { en: "Saved on this phone", bn: null },
  rp_step_received: { en: "Received by the server", bn: null },
  rp_step_seen: { en: "Seen by a coordinator", bn: null },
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
  op_ev_count_verified: { en: "Count verified", bn: null },
  // People counts (S4). Counts from different sources are shown side by side and never added up.
  op_people: { en: "People", bn: null },
  op_people_none: { en: "No report says how many people. Unknown is not zero.", bn: null },
  op_people_note: { en: "Each source is shown separately; counts are never added together.", bn: null },
  op_cond_possibly_trapped: { en: "Possibly trapped", bn: null },
  op_cond_injured: { en: "Injured", bn: null },
  op_cond_needs_help: { en: "Need help", bn: null },
  op_reported: { en: "{count} reported (report #{id})", bn: null },
  op_reported_unknown: { en: "number not given (report #{id})", bn: null },
  op_conflict_flag: { en: "Reports disagree", bn: null },
  op_verified_count: { en: "Verified: {count} — {user}, {org}, {age}", bn: null },
  op_not_verified: { en: "Not verified", bn: null },
  op_verify_count: { en: "Record a verified count", bn: null },
  op_count_condition: { en: "Condition", bn: null },
  op_count_min: { en: "At least", bn: null },
  op_count_max: { en: "At most (empty: or more)", bn: null },
  op_count_note: { en: "How was it verified?", bn: null },
  op_count_save: { en: "Save verified count", bn: null },
  op_ai_suggests: { en: "AI suggests: {priority} (advisory)", bn: null },
  // AI explanation and suggestions (S5). Always labelled AI and advisory; only a coordinator's decision changes anything.
  op_why: { en: "Why this assessment? (AI, advisory)", bn: null },
  op_why_summary: { en: "Summary", bn: null },
  op_why_evidence: { en: "What the report says", bn: null },
  op_why_uncertain: { en: "What is uncertain", bn: null },
  op_why_missing: { en: "What is missing", bn: null },
  op_why_next: { en: "Suggested next human check", bn: null },
  op_why_meta: { en: "Confidence {pct}% (the AI's own estimate) · {provider} / {model} · {prompt}", bn: null },
  op_none: { en: "None given", bn: null },
  op_suggestions: { en: "AI suggestions (a coordinator decides)", bn: null },
  op_sugg_link: { en: "Report #{target} (now in incident #{from}) may describe the same event. Accepting moves it into this incident. (AI suggestion from report #{report})", bn: null },
  op_sugg_priority: { en: "Set priority to {priority}; the official priority now is {current}. (AI suggestion from report #{report})", bn: null },
  op_sugg_moot_priority: { en: "Already the official priority", bn: null },
  op_sugg_moot: { en: "Already in this incident", bn: null },
  op_sugg_accept: { en: "Accept", bn: null },
  op_sugg_reject: { en: "Reject", bn: null },
  op_sugg_decided: { en: "{decision} by {user}, {org}", bn: null },
  op_ev_suggestion_accepted: { en: "AI suggestion accepted", bn: null },
  // Missions (S6). Teams are simulated; nothing here is a real dispatch.
  op_cond_rescued: { en: "Rescued (reported by a team)", bn: null },
  op_rescued: { en: "{count} rescued (mission #{id}, {team})", bn: null },
  op_rescued_pending: { en: "awaiting coordinator approval", bn: null },
  op_rescued_approved: { en: "completion approved by a coordinator", bn: null },
  op_rescued_aborted: { en: "from a mission that was aborted", bn: null },
  op_ack: { en: "Mark report as seen", bn: null },
  op_acked: { en: "Marked as seen by a coordinator. The reporter's page shows this the next time it checks.", bn: null },
  op_missions: { en: "Missions", bn: null },
  op_missions_none: { en: "No team has been requested for this incident.", bn: null },
  op_mission_line: { en: "{team} · {status}", bn: null },
  op_request_team: { en: "Request a team (simulated)", bn: null },
  op_request_team_label: { en: "Team", bn: null },
  op_request_brief: { en: "What should the team do?", bn: null },
  op_request_save: { en: "Request team", bn: null },
  op_approve: { en: "Approve completion", bn: null },
  op_abort: { en: "Abort mission", bn: null },
  op_abort_reason: { en: "Reason for aborting", bn: null },
  ms_requested: { en: "Requested", bn: null },
  ms_acknowledged: { en: "Acknowledged", bn: null },
  ms_en_route: { en: "On the way", bn: null },
  ms_on_site: { en: "On site", bn: null },
  ms_completion_reported: { en: "Completion reported", bn: null },
  ms_completed: { en: "Completed", bn: null },
  ms_aborted: { en: "Aborted", bn: null },
  // Field page (S6), for responders on a phone.
  fd_title: { en: "My team's missions", bn: null },
  fd_team: { en: "Team: {team}", bn: null },
  fd_simulated: { en: "Demonstration: teams, missions and places are simulated. Your position is not tracked.", bn: null },
  fd_sign_in: { en: "Sign in as a field responder to see your team's missions.", bn: null },
  fd_none: { en: "No missions for your team right now.", bn: null },
  fd_coordinator: { en: "You are signed in as a coordinator: this page lists every team's missions. Field steps you take here are recorded under your name.", bn: null },
  fd_where: { en: "Where: {lat}, {lon}", bn: null },
  fd_people: { en: "People in reports: {people}", bn: null },
  fd_reports: { en: "What reporters said", bn: null },
  fd_history: { en: "Mission history", bn: null },
  fd_note: { en: "Note (optional)", bn: null },
  fd_do_acknowledged: { en: "Acknowledge mission", bn: null },
  fd_do_en_route: { en: "We are on the way", bn: null },
  fd_do_on_site: { en: "We are on site", bn: null },
  fd_do_completion_reported: { en: "Report completion", bn: null },
  fd_wait: { en: "Waiting for the coordinator to approve completion.", bn: null },
  fd_done: { en: "Saved.", bn: null },
  fd_stale: { en: "This mission changed since you opened it. It has been reloaded; check and try again.", bn: null },
  fd_failed: { en: "That did not work: {reason}", bn: null },
  fd_loading: { en: "Loading your team's missions…", bn: null },
  fd_load_failed: { en: "Could not load missions. Check the connection; this page tries again every 5 seconds.", bn: null },
  fd_stale_data: { en: "Could not refresh. Showing missions as loaded {age}; they may have changed.", bn: null },
  fd_changed: { en: "This mission was just updated elsewhere; it is now: {status}. Check before the next step.", bn: null },
  fd_incident: { en: "Incident #{id}: {status}", bn: null },
  op_ev_suggestion_rejected: { en: "AI suggestion rejected", bn: null },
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
  qd_back: { en: "Back to the earthquake list", bn: null },
  qd_heading: { en: "Magnitude {mag} earthquake", bn: null },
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
