// Node-only startup work. Kept in its own file because instrumentation.ts is also compiled for the edge
// runtime (once a middleware exists), where better-sqlite3 cannot load.
import { getDb } from "./lib/db";
import { errorCode } from "./lib/http";

export function openDatabaseAtStartup() {
  try {
    getDb();
  } catch (err) {
    // Keep serving: every route answers 503 and logs the same code until the file is fixed.
    console.error(`[quakeshield] database not ready: ${errorCode(err)}`);
  }
}
