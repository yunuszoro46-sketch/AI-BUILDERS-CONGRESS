import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { MISSION_STATUSES, updateMission, type MissionStatus } from "@/lib/missions";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S6: one mission step. Body {to, expected_from, rescued?, note?}. The assigned team's responders take the field steps;
// a coordinator approves completion or aborts (reason required). The team check is in missions.ts, not here.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/missions/:id/updates", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const to = str(b.to);
    const from = str(b.expected_from);
    const isStatus = (v: string | null): v is MissionStatus => v !== null && (MISSION_STATUSES as readonly string[]).includes(v);
    if (!isStatus(to) || !isStatus(from)) return badRequest("to and expected_from: mission statuses");
    if (b.rescued !== undefined && b.rescued !== null && typeof b.rescued !== "number") return badRequest("rescued: a number or null");
    if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return badRequest("note: must be text");
    updateMission(getDb(), actor, { missionId: id, to, expectedFrom: from, rescued: (b.rescued as number | null | undefined) ?? null, note: str(b.note) });
    return json({ ok: true });
  });
}
