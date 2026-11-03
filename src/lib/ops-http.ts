// S2: the one wrapper every /api/ops/* route uses. Server only.
// Turns the session cookie into an Actor (401 without one), refuses writes from an Origin that is not allowed (403,
// CSRF), and maps the modules' own refusals to HTTP. It does NOT decide who may do what: the modules check the Actor
// themselves (N1), so a field responder reaching a coordinator action gets the module's 403.

import { actorFrom, originAllowed, readSessionToken, type Actor } from "./access";
import { getDb } from "./db";
import { badRequest, json, readJsonBody, unavailable } from "./http";
import { IncidentError } from "./incidents";
import { isUuid } from "./validate";

const STATUS = { forbidden: 403, not_found: 404, conflict: 409, invalid: 400 } as const;

export async function opsRoute(req: Request, route: string, write: boolean, handle: (actor: Actor) => Promise<Response> | Response): Promise<Response> {
  try {
    if (write && !originAllowed(req)) return json({ error: "forbidden", reason: "origin not allowed" }, 403);
    const actor = actorFrom(getDb(), readSessionToken(req));
    if (!actor) return json({ error: "unauthorized" }, 401);
    return await handle(actor);
  } catch (err) {
    if (err instanceof IncidentError) return json({ error: err.code, reason: err.message }, STATUS[err.code]);
    return unavailable(route, err);
  }
}

// Reads a JSON object body, or answers 400.
export async function objectBody(req: Request): Promise<Record<string, unknown> | Response> {
  const body = await readJsonBody(req); // the shared size and JSON checks
  if (!body.ok) return badRequest(body.reason);
  const value = body.value;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return badRequest("body: must be a JSON object");
  return value as Record<string, unknown>;
}

export const idOr400 = (id: string) => (isUuid(id) ? null : badRequest("id: must be a lowercase UUID"));
export const str = (v: unknown) => (typeof v === "string" ? v : null);
