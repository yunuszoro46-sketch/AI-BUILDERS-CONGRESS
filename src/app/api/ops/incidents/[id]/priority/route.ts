import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { setPriority, type IncidentPriority } from "@/lib/incidents";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S2: the coordinator's priority for this incident. Body {priority}. AI never sets this.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/incidents/:id/priority", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const priority = str(b.priority);
    if (!priority) return badRequest("priority: required");
    setPriority(getDb(), actor, { incidentId: id, priority: priority as IncidentPriority });
    return json({ ok: true });
  });
}
