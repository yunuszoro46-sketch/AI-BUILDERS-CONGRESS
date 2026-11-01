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
    return status ? json(status) : notFound();
  } catch (err) {
    return unavailable("/api/status/:id", err);
  }
}
