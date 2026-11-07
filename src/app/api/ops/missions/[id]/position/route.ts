import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { idOr400, objectBody, opsRoute } from "@/lib/ops-http";
import { recordPosition } from "@/lib/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S8b: the team's position while en route. Body {lat, lon, source: "gps" | "simulated"}. The field phone shares its GPS
// (switched on by the responder) or runs the SIMULATED demo walk; a coordinator may post too. Team check in team.ts.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/missions/:id/position", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    if (typeof b.lat !== "number" || typeof b.lon !== "number") return badRequest("lat and lon: numbers");
    if (b.source !== "gps" && b.source !== "simulated") return badRequest("source: gps or simulated");
    recordPosition(getDb(), actor, { missionId: id, lat: b.lat, lon: b.lon, source: b.source });
    return json({ ok: true });
  });
}
