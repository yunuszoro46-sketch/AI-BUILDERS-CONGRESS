import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { recordVerifiedCount } from "@/lib/incidents";
import { idOr400, objectBody, opsRoute, str } from "@/lib/ops-http";
import type { Condition } from "@/lib/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S4: a coordinator records the official (verified) count for one condition. Body {condition, min, max, note?}; max null
// means "or more". The reports' own counts are never changed and stay shown beside it.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/incidents/:id/people", true, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    const condition = str(b.condition);
    // max must be present: a missing max is not the same claim as "or more" (null), so it is refused, not guessed.
    if (!condition || typeof b.min !== "number" || !("max" in b) || (b.max !== null && typeof b.max !== "number")) {
      return badRequest("condition (text), min (number) and max (number, or null for \"or more\"): required");
    }
    if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return badRequest("note: must be text");
    recordVerifiedCount(getDb(), actor, { incidentId: id, condition: condition as Condition, min: b.min, max: b.max as number | null, note: str(b.note) });
    return json({ ok: true });
  });
}
