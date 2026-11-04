import { getDb } from "@/lib/db";
import { badRequest, json } from "@/lib/http";
import { decideSuggestion, type IncidentPriority } from "@/lib/incidents";
import { objectBody, opsRoute, str } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S5: a coordinator accepts or rejects one AI suggestion, once. Body {decision: "accepted" | "rejected", note?,
// expected_target_incident? (accepting a link: where the other report was when the coordinator looked),
// expected_priority? (accepting a priority: the official priority they saw, or null)}. Stale → 409. Accepting runs the
// normal link or priority write under the coordinator's name; the AI never changes anything itself.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/suggestions/:id/decision", true, async (actor) => {
    const { id } = await ctx.params;
    if (!/^[1-9][0-9]{0,15}$/.test(id)) return badRequest("id: must be a positive whole number");
    const b = await objectBody(req);
    if (b instanceof Response) return b;
    if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return badRequest("note: must be text");
    const decision = str(b.decision);
    if (decision !== "accepted" && decision !== "rejected") return badRequest("decision: accepted or rejected");
    const expTarget = b.expected_target_incident;
    const expPriority = b.expected_priority;
    if (expTarget !== undefined && expTarget !== null && typeof expTarget !== "string") return badRequest("expected_target_incident: text or null");
    if (expPriority !== undefined && expPriority !== null && typeof expPriority !== "string") return badRequest("expected_priority: text or null");
    decideSuggestion(getDb(), actor, {
      suggestionId: Number(id), decision, note: str(b.note),
      expectedTargetIncident: expTarget as string | null | undefined,
      expectedPriority: expPriority as IncidentPriority | null | undefined,
    });
    return json({ ok: true });
  });
}
