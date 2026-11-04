import { runAfterResponse } from "@/lib/after-response";
import { assessmentState, autoAssess, autoDepsFromEnv } from "@/lib/auto-assess";
import { getDb } from "@/lib/db";
import { isKnownEdge } from "@/lib/graph-edges";
import { badRequest, json, methodNotAllowed, optionsHandler, readJsonBody, unavailable } from "@/lib/http";
import { findReceipt, saveReport } from "@/lib/reports";
import { validateReport } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The browser demo's one entry (no PIN). Same save as POST /api/report, then the answer goes out at once with the
// receipt and the assessment's current state ("pending" for a new report). The assessment runs on the server AFTER the
// response (AI-3b, src/lib/auto-assess.ts), so the save never waits on or depends on the AI. A repeat of the same id is
// the same POST: one row, the original receipt, the stored assessment, and at most a retry within the attempt cap.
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
    const state = assessmentState(db, id);
    if (state.status !== "ok") {
      const deps = autoDepsFromEnv(process.env);
      runAfterResponse(() => autoAssess(getDb(), id, deps));
    }
    // N3 (S3): the citizen gets the receipt and the assessment's status only; never the assessment itself, which names
    // other reports and is coordinator information.
    const assessment_status = state.status === "ok" || state.status === "unavailable" ? state.status : "pending";
    return json({ receipt: JSON.parse(receiptText), assessment_status });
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
