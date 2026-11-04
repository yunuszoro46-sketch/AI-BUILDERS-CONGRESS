// Node-only startup work. Kept in its own file because instrumentation.ts is also compiled for the edge
// runtime (once a middleware exists), where better-sqlite3 cannot load.
import { autoDepsFromEnv, startupSweepAllowed, sweepPending } from "./lib/auto-assess";
import { getDb } from "./lib/db";
import { errorCode } from "./lib/http";

const STARTUP_SWEEP_LIMIT = 50;

export function openDatabaseAtStartup() {
  try {
    getDb();
  } catch (err) {
    // Keep serving: every route answers 503 and logs the same code until the file is fixed.
    console.error(`[quakeshield] database not ready: ${errorCode(err)}`);
    return;
  }
  // S5: assess reports saved before this start that never got an assessment (bounded; never blocks startup; local mock
  // only, see startupSweepAllowed).
  const deps = autoDepsFromEnv(process.env);
  if (!startupSweepAllowed(deps)) return;
  void sweepPending(getDb(), deps, STARTUP_SWEEP_LIMIT).then(
    (r) => r.attempted > 0 && console.log(`[quakeshield] startup sweep: ${r.stored} of ${r.attempted} assessed`),
    (err) => console.error(`[quakeshield] startup sweep ${errorCode(err)}`),
  );
}
