import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed, notFound, optionsHandler, unavailable } from "@/lib/http";
import { assessmentState } from "@/lib/auto-assess";
import { getStatus } from "@/lib/reports";
import { citizenMission } from "@/lib/team";
import { isUuid } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return badRequest("id: must be a lowercase UUID");
    const db = getDb();
    const status = getStatus(db, id);
    if (!status) return notFound();
    // S3: the report's own assessment status (pending / ok / unavailable) so /report can show progress. Only the status:
    // the assessment itself is coordinator information (N3). A report id is a bearer capability; nothing here names
    // another report. server_time is the gateway clock now, not stored: a phone compares it with its own clock.
    const st = assessmentState(db, id).status;
    const assessment_status = st === "ok" || st === "unavailable" ? st : "pending";
    // S8b (owner-approved contract change, 7 Nov 2026): the team on its way to this report's incident, or null.
    return json({ ...status, assessment_status, mission: citizenMission(db, id), server_time: new Date().toISOString() });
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
