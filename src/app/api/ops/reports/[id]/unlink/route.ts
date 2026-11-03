import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { unlink } from "@/lib/incidents";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S2: take this report out of its incident into a new one. Body {expected_incident}. Answers the new incident id.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/reports/:id/unlink", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const expectedIncident = str(b.expected_incident);
    if (!expectedIncident) return badRequest("expected_incident: required");
    return json({ incident_id: unlink(getDb(), actor, { reportId: id, expectedIncident }) });
  });
}
