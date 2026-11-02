// Every survivor-facing string lives here. Chip text is exact (plan section 4, "State machine
// contract"); do not paraphrase. The Bangla text is the initial approved product copy;
// independent Bangla usability review is still pending.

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
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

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
  sos: { en: "SOS", bn: null },
  report: { en: "Report", bn: null },
  route: { en: "Route", bn: null },
  low_accuracy: { en: "Location is approximate: about ±{m} m. The circle shows the uncertainty.", bn: null },
  no_fix: { en: "No location yet. Long-press the map to place a pin where you are.", bn: null },
  manual_pin: { en: "Pin placed by hand", bn: null },
  manual_pin_hint: { en: "Long-press the map to move the pin.", bn: null },
  clear_pin: { en: "Remove pin", bn: null },
  locating: { en: "Finding your location…", bn: null },
  map_built: { en: "Map built {date}", bn: null },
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
