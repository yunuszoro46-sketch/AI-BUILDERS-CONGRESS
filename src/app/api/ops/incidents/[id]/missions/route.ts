import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { requestMission } from "@/lib/missions";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S6: a coordinator requests one simulated team for this incident. Body {team, brief}. Answers {mission_id}.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/incidents/:id/missions", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const team = str(b.team);
    const brief = str(b.brief);
    if (!team || brief === null) return badRequest("team and brief: required text");
    return json({ mission_id: requestMission(getDb(), actor, { incidentId: id, team, brief }) });
  });
}
