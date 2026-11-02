import { pinOk } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, optionsHandler, unauthorized, unavailable } from "@/lib/http";
import { requestLocate } from "@/lib/reports";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A verifier asks one SOS phone to make a sound (T17). PIN first, before the id is read. It is not a
// state and never goes through transition(); see requestLocate() in reports.ts.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!pinOk(req)) return unauthorized();
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    const result = requestLocate(getDb(), id);
    return json(result.body, result.status);
  } catch (err) {
    return unavailable("/api/alert/:id", err);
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
