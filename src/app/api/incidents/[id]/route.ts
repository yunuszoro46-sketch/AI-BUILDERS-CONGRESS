import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, notFound, optionsHandler, unavailable } from "@/lib/http";
import { getIncident } from "@/lib/report-feed";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One incident, in the same shape as an item of GET /api/incidents, including assessment_status (pending, ok or
// unavailable). /report polls it after a save to show the assessment's progress. Read only: never calls a provider.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    const incident = getIncident(getDb(), id);
    return incident ? json({ as_of: new Date().toISOString(), incident }) : notFound();
  } catch (err) {
    return unavailable("/api/incidents/:id", err);
  }
}

const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
