// Runs once when the server starts (not at build time). Opens the database now, so the absolute
// path is printed at startup and a bad file or schema is reported before the first request.
export async function register() {
  // The block form lets Next drop this branch from the edge bundle.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { openDatabaseAtStartup } = await import("./instrumentation-node");
    openDatabaseAtStartup();
  }
}
