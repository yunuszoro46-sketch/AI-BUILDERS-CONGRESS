import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { link } from "@/lib/incidents";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S2: link a report into this incident. Body {report_id, expected_from}: expected_from is the incident the coordinator
// saw the report in; if it has moved since, 409.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/incidents/:id/link", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const reportId = str(b.report_id);
    const expectedFrom = str(b.expected_from);
    if (!reportId || !expectedFrom) return badRequest("report_id and expected_from: required");
    link(getDb(), actor, { reportId, incidentId: id, expectedFrom });
    return json({ ok: true });
  });
}
