import { getProvider } from "@/lib/ai";
import { unavailableWire, resultWire } from "@/lib/assess-wire";
import { assessReport } from "@/lib/assessments";
import { getDb } from "@/lib/db";
import { isKnownEdge } from "@/lib/graph-edges";
import { badRequest, json, methodNotAllowed, optionsHandler, readJsonBody, unavailable } from "@/lib/http";
import { findReceipt, saveReport } from "@/lib/reports";
import { noteAssessmentUnavailable } from "@/lib/review";
import { validateReport } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The browser demo's one entry (no PIN). Same save as POST /api/report, then the assessment runs on the server in the
// same request. The save is committed first and never depends on the assessment: if the assessment is off, throttled,
// fails or throws, the report is still saved and the answer says "unavailable". A repeat of the same id is the same
// POST: one row, the original receipt, and the stored assessment (never a second AI call).
export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    if (!body.ok) return badRequest(body.reason, "invalid_report");
    const checked = validateReport(body.value);
    if (!checked.ok) return badRequest(checked.reason, "invalid_report");
    const db = getDb();
    let receiptText = findReceipt(db, checked.report.id);
    if (receiptText === null) {
      if (checked.report.kind === "hazard" && !isKnownEdge(checked.report.edge_id as string)) {
        return badRequest("edge_id: not an edge of the ward graph", "invalid_report");
      }
      receiptText = saveReport(db, checked.report);
    }
    const id = checked.report.id;
    let assessment;
    try {
      const choice = getProvider(process.env);
      const perMinute = Number(process.env.AI_MAX_PER_MINUTE);
      const result = await assessReport(db, id, {
        provider: choice.provider,
        reason: choice.reason,
        maxPerMinute: Number.isInteger(perMinute) && perMinute > 0 ? perMinute : undefined,
      });
      assessment = resultWire(id, result);
      if (assessment.status === "unavailable" && result.kind !== "stored" && result.kind !== "limit_reached") noteAssessmentUnavailable(db, id, assessment.failure_reason ?? "unavailable");
    } catch {
      assessment = unavailableWire(id, "assessment_error");
      try { noteAssessmentUnavailable(db, id, "assessment_error"); } catch { /* the save already succeeded; the timeline note is best effort here */ }
    }
    return json({ receipt: JSON.parse(receiptText), assessment });
  } catch (err) {
    return unavailable("/api/submit", err);
  }
}

const notAllowed = methodNotAllowed("POST, OPTIONS");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("POST, OPTIONS");
