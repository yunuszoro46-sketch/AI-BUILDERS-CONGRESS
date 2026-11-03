import { getProvider } from "@/lib/ai";
import { unavailableAssessment } from "@/lib/assessment";
import { assessReport, REPORT_VERSION, type StoredAssessment } from "@/lib/assessments";
import { pinOk } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, optionsHandler, unauthorized, unavailable } from "@/lib/http";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Ask for the AI assessment of one stored report (AI-triage slice, task 3). PIN first, before the id. The request body
// is never read: a client cannot supply or change an assessment. A good assessment is made once per report version and
// then served from the database; this route never changes the report or its state.
const wire = (s: StoredAssessment, cached: boolean) => ({
  report_id: s.report_id,
  report_version: s.report_version,
  status: s.status,
  assessment: s.assessment,
  provider: s.provider,
  model: s.model,
  prompt_version: s.prompt_version,
  failure_reason: s.failure_reason,
  attempts: s.attempts_total,
  cached,
  created_at: s.created_at,
  assessed_at: s.assessed_at,
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!pinOk(req)) return unauthorized();
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    const choice = getProvider(process.env);
    const perMinute = Number(process.env.AI_MAX_PER_MINUTE);
    const result = await assessReport(getDb(), id, {
      provider: choice.provider,
      reason: choice.reason,
      maxPerMinute: Number.isInteger(perMinute) && perMinute > 0 ? perMinute : undefined,
    });
    switch (result.kind) {
      case "not_found":
        return json({ error: "not_found", reason: "no report with that id" }, 404);
      case "rate_limited":
        return json({ error: "rate_limited", reason: "too many AI assessments this minute; try again shortly" }, 429);
      case "not_configured":
        // Honest, not a fake success: no AI ran, nothing was stored, and the safe fallback says a human must review.
        return json({
          report_id: id,
          report_version: REPORT_VERSION,
          status: "unavailable",
          assessment: unavailableAssessment(),
          provider: null,
          model: null,
          prompt_version: null,
          failure_reason: result.reason,
          attempts: 0,
          cached: false,
          created_at: null,
          assessed_at: null,
        });
      case "limit_reached":
        return json(wire(result.stored, true));
      case "stored":
        return json(wire(result.stored, result.cached));
    }
  } catch (err) {
    return unavailable("/api/assess/:id", err);
  }
}

// Anything else answers 405 with Allow and no-store.
const notAllowed = methodNotAllowed("POST, OPTIONS");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("POST, OPTIONS");
