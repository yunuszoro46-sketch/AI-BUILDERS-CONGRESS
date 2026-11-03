import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { verify, type IncidentStatus } from "@/lib/incidents";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S2: verify an open incident. Body {what, how, expected_from}. Recorded with the coordinator's name and organisation.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/incidents/:id/verify", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const what = str(b.what);
    const how = str(b.how);
    const expectedFrom = str(b.expected_from);
    if (what === null || how === null || !expectedFrom) return badRequest("what, how and expected_from: required");
    verify(getDb(), actor, { incidentId: id, what, how, expectedFrom: expectedFrom as IncidentStatus });
    return json({ ok: true });
  });
}
