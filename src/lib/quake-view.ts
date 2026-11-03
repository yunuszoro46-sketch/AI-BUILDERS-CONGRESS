// W2: small pure helpers for the /quakes page. No I/O.

import { magnitudeBand } from "./quakes";

// The minimum-magnitude chips: All, 3+, 4+, 5+, 6+.
export const MAG_FILTERS: readonly (number | null)[] = [null, 3, 4, 5, 6];

// The design token for a magnitude's colour (globals.css). The map reads the same token at run time.
export const magToken = (mag: number): string => `--qs-mag-${magnitudeBand(mag)}`;

const DHAKA_HH_MM = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// "HH:MM" in Asia/Dhaka, the same clock the report chips use. A time that cannot be read gives null; a time is never invented.
export function hhmmDhaka(iso: string): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const parts = DHAKA_HH_MM.formatToParts(ms);
  const hour = parts.find((p) => p.type === "hour")?.value;
  const minute = parts.find((p) => p.type === "minute")?.value;
  return hour && minute ? `${hour}:${minute}` : null;
}

// W3: full date and time for the detail page. A time that cannot be read gives null.
const dateTime = (timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DHAKA_DT = dateTime("Asia/Dhaka");
const UTC_DT = dateTime("UTC");
const fmt = (f: Intl.DateTimeFormat, iso: string): string | null => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : f.format(ms);
};
export const dhakaDateTime = (iso: string) => fmt(DHAKA_DT, iso);
export const utcDateTime = (iso: string) => fmt(UTC_DT, iso);

// "4 Nov" from a YYYY-MM-DD day (already a Dhaka day, so it is read as a plain date).
const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
export function dayLabel(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(day + "T00:00:00Z");
  return Number.isNaN(ms) ? null : DAY.format(ms);
}
