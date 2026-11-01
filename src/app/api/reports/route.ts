import { pinOk } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { json, methodNotAllowed, optionsHandler, unauthorized, unavailable } from "@/lib/http";
import { listReports } from "@/lib/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Verifier dashboard feed. Needs the X-Verifier-Pin header; a PIN in the URL is not accepted.
export async function GET(req: Request) {
  if (!pinOk(req)) return unauthorized();
  try {
    return json({ as_of: new Date().toISOString(), reports: listReports(getDb()) });
  } catch (err) {
    return unavailable("/api/reports", err);
  }
}

// Anything else answers 405 with Allow and no-store.
const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
