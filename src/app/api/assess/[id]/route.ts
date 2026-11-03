import { getProvider } from "@/lib/ai";
import { storedWire, unavailableWire } from "@/lib/assess-wire";
import { assessReport } from "@/lib/assessments";
import { pinOk } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, optionsHandler, unauthorized, unavailable } from "@/lib/http";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Ask for the AI assessment of one stored report (AI-triage slice, task 3). PIN first, before the id. The request body
// is never read: a client cannot supply or change an assessment. A good assessment is made once per report version and
// then served from the database; this route never changes the report or its state.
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
        return json(unavailableWire(id, result.reason));
      case "limit_reached":
        return json(storedWire(result.stored, true));
      case "stored":
        return json(storedWire(result.stored, result.cached));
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
