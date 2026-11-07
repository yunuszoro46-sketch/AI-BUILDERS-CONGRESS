// S8 (owner, 7 Nov 2026): part of `npm run demo:reset`. Node only.
//
// Owns: moving the current demo database aside so a fresh one can start.
// Must not: delete anything. The database and its -wal and -shm files are renamed, never removed, and an earlier copy
// is never overwritten.

import fs from "node:fs";

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

// Returns the new path of the moved database, or null when there was none.
export function moveAside(dbPath: string, now: Date): string | null {
  if (!fs.existsSync(dbPath)) return null;
  let target = `${dbPath}.before-reset-${stamp(now)}`;
  for (let n = 2; fs.existsSync(target); n++) target = `${dbPath}.before-reset-${stamp(now)}-${n}`;
  for (const suffix of ["", "-wal", "-shm"]) {
    if (fs.existsSync(dbPath + suffix)) fs.renameSync(dbPath + suffix, target + suffix);
  }
  return target;
}
