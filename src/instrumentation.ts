// Runs once when the server starts (not at build time). Opens the database now, so the absolute
// path is printed at startup and a bad file or schema is reported before the first request.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getDb } = await import("./lib/db");
  const { errorCode } = await import("./lib/http");
  try {
    getDb();
  } catch (err) {
    // Keep serving: every route answers 503 and logs the same code until the file is fixed.
    console.error(`[quakeshield] database not ready: ${errorCode(err)}`);
  }
}
