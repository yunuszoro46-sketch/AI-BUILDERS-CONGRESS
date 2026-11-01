import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, notFound, optionsHandler, unavailable } from "@/lib/http";
import { getStatus } from "@/lib/reports";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    const status = getStatus(getDb(), id);
    // server_time is the gateway clock now, not stored: a phone compares it with its own clock.
    return status ? json({ ...status, server_time: new Date().toISOString() }) : notFound();
  } catch (err) {
    return unavailable("/api/status/:id", err);
  }
}

// Anything else answers 405 with Allow and no-store.
const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
