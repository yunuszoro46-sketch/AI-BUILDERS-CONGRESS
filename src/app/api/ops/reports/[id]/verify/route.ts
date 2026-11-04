import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, optionsHandler, readJsonBody } from "@/lib/http";
import { opsRoute } from "@/lib/ops-http";
import { VERIFY_STATES, applyVerify, type VerifyState } from "@/lib/reports";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REASON_MAX = 40;

// The only way a report moves to acknowledged, confirmed or cleared (invariant 9). S3: a signed-in coordinator's session
// (checked before the id or the body is read) replaces the retired verifier PIN; applyVerify checks the Actor itself.
// Lifecycle legality comes from transition() in state.ts; report kind is checked in applyVerify.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return opsRoute(req, "/api/ops/reports/:id/verify", true, async (actor) => {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");

    const body = await readJsonBody(req);
    if (!body.ok) return badRequest(body.reason);
    if (typeof body.value !== "object" || body.value === null || Array.isArray(body.value)) {
      return badRequest("body: must be a JSON object");
    }
    const { state, reason } = body.value as { state?: unknown; reason?: unknown };

    if (typeof state !== "string" || !(VERIFY_STATES as readonly string[]).includes(state)) {
      return badRequest("state: must be acknowledged, confirmed or cleared");
    }
    if (reason !== undefined && typeof reason !== "string") return badRequest("reason: must be a string");
    if (state === "cleared") {
      if (typeof reason !== "string" || !/^\S+$/u.test(reason) || [...reason].length > REASON_MAX) {
        return badRequest(`reason: clearing needs a one-word reason, at most ${REASON_MAX} characters`);
      }
    }

    const result = applyVerify(getDb(), actor, id, state as VerifyState, reason as string | undefined);
    return json(result.body, result.status);
  });
}

// Anything else answers 405 with Allow and no-store.
const notAllowed = methodNotAllowed("POST, OPTIONS");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("POST, OPTIONS");
