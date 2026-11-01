import { getDb } from "@/lib/db";
import { badRequest, json, notFound, unavailable } from "@/lib/http";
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
