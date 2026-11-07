import { CITIZEN } from "@/lib/access";
import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, optionsHandler, unavailable } from "@/lib/http";
import { IncidentError } from "@/lib/incidents";
import { recordSignal } from "@/lib/team";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S8b (owner, 7 Nov 2026): the person who reported signals the team on its way to them. The report id is the key, as for
// GET /api/status/:id. Accepted only while that incident has a team en route or on site; one stored signal per report
// every few seconds (team.ts). The answer says only whether it was stored and when.
const STATUS = { forbidden: 403, not_found: 404, conflict: 409, invalid: 400 } as const;

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    return json(recordSignal(getDb(), CITIZEN, id, new Date()));
  } catch (err) {
    if (err instanceof IncidentError) return json({ error: err.code, reason: err.message }, STATUS[err.code]);
    return unavailable("/api/signal/:id", err);
  }
}

const notAllowed = methodNotAllowed("POST, OPTIONS");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("POST, OPTIONS");
