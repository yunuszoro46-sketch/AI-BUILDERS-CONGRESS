import { getDb } from "@/lib/db";
import { json, methodNotAllowed, optionsHandler, unavailable } from "@/lib/http";
import { listIncidents } from "@/lib/report-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Responder feed for the browser demo: every report with its stored AI assessment, most urgent first. No PIN (the PIN
// is not part of the active demo path). Read only; it never calls a provider. Device ids and SOS profile fields are
// never selected.
export async function GET() {
  try {
    return json({ as_of: new Date().toISOString(), incidents: listIncidents(getDb()) });
  } catch (err) {
    return unavailable("/api/incidents", err);
  }
}

const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
