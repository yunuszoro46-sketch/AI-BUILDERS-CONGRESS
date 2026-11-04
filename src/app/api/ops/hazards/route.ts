import { getDb } from "@/lib/db";
import { json, methodNotAllowed, optionsHandler } from "@/lib/http";
import { opsRoute } from "@/lib/ops-http";
import { listHazards } from "@/lib/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One row per edge with the strongest state; cleared is omitted. S3: coordinators only (was public /api/hazards; hazard
// locations are not public). listHazards checks the Actor itself.
export async function GET(req: Request) {
  return opsRoute(req, "/api/ops/hazards", false, (actor) => {
    const now = new Date().toISOString();
    return json({ as_of: now, server_time: now, hazards: listHazards(getDb(), actor) });
  });
}

const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
