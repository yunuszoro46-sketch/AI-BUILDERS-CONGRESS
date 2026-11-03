import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { setStatus, type IncidentStatus } from "@/lib/incidents";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S2: dismiss (reason required), resolve or close. Body {to, expected_from, note}.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/incidents/:id/status", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const to = str(b.to);
    const expectedFrom = str(b.expected_from);
    if (!to || !expectedFrom) return badRequest("to and expected_from: required");
    setStatus(getDb(), actor, { incidentId: id, to: to as IncidentStatus, expectedFrom: expectedFrom as IncidentStatus, note: str(b.note) });
    return json({ ok: true });
  });
}
