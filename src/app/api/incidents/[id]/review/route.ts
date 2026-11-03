import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, notFound, optionsHandler, readJsonBody, unavailable } from "@/lib/http";
import { appendEvent, getReviewStatus, listEvents, ReviewError, type EventType } from "@/lib/review";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Coordinator review of one incident. GET: status and timeline. POST: one action, which appends one timeline event; the
// transition is checked in review.ts. The body can never carry an assessment or report field, and this route never
// touches the report, its state, or the stored AI assessment. Passphrase protection is added in T3.
const ACTIONS: Record<string, EventType> = {
  mark_reviewed: "human_reviewed",
  add_note: "note_added",
  set_next_action: "action_noted",
  close: "closed",
};

type Ctx = { params: Promise<{ id: string }> };

function view(id: string) {
  const db = getDb();
  const review_status = getReviewStatus(db, id);
  return review_status === null ? null : { incident_id: id, review_status, events: listEvents(db, id) };
}

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    const v = view(id);
    return v ? json(v) : notFound();
  } catch (err) {
    return unavailable("/api/incidents/:id/review", err);
  }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    const body = await readJsonBody(req);
    if (!body.ok) return badRequest(body.reason);
    const b = body.value as Record<string, unknown> | null;
    if (typeof b !== "object" || b === null || Array.isArray(b)) return badRequest("body: must be a JSON object");
    const type = typeof b.action === "string" && Object.hasOwn(ACTIONS, b.action) ? ACTIONS[b.action] : undefined;
    if (!type) return badRequest("action: one of " + Object.keys(ACTIONS).join(", "));
    if (typeof b.actor !== "string") return badRequest("actor: required");
    if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return badRequest("note: must be text");
    try {
      appendEvent(getDb(), { incident_id: id, type, actor: b.actor, note: b.note as string | null | undefined });
    } catch (e) {
      if (e instanceof ReviewError) {
        if (e.code === "not_found") return notFound();
        if (e.code === "illegal_transition") return json({ error: "illegal_transition", reason: e.message }, 409);
        return badRequest(e.message);
      }
      throw e;
    }
    return json(view(id));
  } catch (err) {
    return unavailable("/api/incidents/:id/review", err);
  }
}

const notAllowed = methodNotAllowed("GET, POST, OPTIONS");
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, POST, OPTIONS");
