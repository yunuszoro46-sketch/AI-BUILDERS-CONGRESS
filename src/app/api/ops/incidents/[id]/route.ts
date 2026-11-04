import { assessmentState } from "@/lib/auto-assess";
import { getDb } from "@/lib/db";
import { json, methodNotAllowed } from "@/lib/http";
import { viewIncident } from "@/lib/incidents";
import { idOr400, opsRoute } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S2/S4: one incident for a coordinator: its reports (original text, never the device id or profile), people counts per
// source (never totalled), each report's AI assessment state (advisory, labelled as AI on screen), and the whole history
// with names and organisations.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/incidents/:id", false, async (actor) => {
    const { id } = await ctx.params;
    const bad = idOr400(id);
    if (bad) return bad;
    const db = getDb();
    const v = viewIncident(db, actor, id);
    const reports = v.reports.map((r) => {
      const st = assessmentState(db, r.id);
      const ai =
        st.status === "ok" ? { status: "ok", ...st.stored.assessment, provider: st.stored.provider, model: st.stored.model, prompt_version: st.stored.prompt_version, assessed_at: st.stored.assessed_at }
        : st.status === "unavailable" ? { status: "unavailable", failure_reason: st.failure_reason }
        : { status: "pending" };
      return { ...r, ai };
    });
    return json({ incident: v.incident, reports, people: v.people, suggestions: v.suggestions, missions: v.missions, timeline: v.timeline });
  });
}
export const POST = methodNotAllowed("GET");
