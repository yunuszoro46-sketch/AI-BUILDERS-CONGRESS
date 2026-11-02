// Demo reports carry this prefix at the start of `note`, because the report contract has no "simulated"
// field and `device_id` is never returned to the dashboard. The dashboard shows a SIMULATED label on any
// row for which isSimulated() is true. scripts/seed-demo.mjs uses the same text (a test keeps them equal).
export const SIMULATED_PREFIX = "SIMULATED: ";

export function isSimulated(note: string | null | undefined): boolean {
  return typeof note === "string" && note.startsWith(SIMULATED_PREFIX);
}
