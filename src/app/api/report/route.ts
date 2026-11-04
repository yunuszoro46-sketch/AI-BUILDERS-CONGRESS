import { scheduleAssessment } from "@/lib/auto-assess";
import { getDb } from "@/lib/db";
import { badRequest, jsonText, methodNotAllowed, optionsHandler, readJsonBody, unavailable } from "@/lib/http";
import { isKnownEdge } from "@/lib/graph-edges";
import { findReceipt, saveReport } from "@/lib/reports";
import { validateReport } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Phone -> gateway. Idempotent on `id`: a repeat returns the original receipt byte-for-byte.
// Bad input is 400 with a reason. A storage fault is 503, never 500 (see http.ts).
// S7: the citizen page's queue sends here, so the assessment is scheduled after the response, as in /api/submit. The
// answer stays the receipt alone; the save never waits on the AI.
export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    if (!body.ok) return badRequest(body.reason, "invalid_report");
    const checked = validateReport(body.value);
    if (!checked.ok) return badRequest(checked.reason, "invalid_report");
    const db = getDb();
    // A repeat of a stored report gets its original receipt whatever the graph says now.
    let receipt = findReceipt(db, checked.report.id);
    if (receipt === null) {
      // R12: a hazard must sit on an edge of the ward graph. Unknown edges are refused, never silently kept.
      if (checked.report.kind === "hazard" && !isKnownEdge(checked.report.edge_id as string)) {
        return badRequest("edge_id: not an edge of the ward graph", "invalid_report");
      }
      receipt = saveReport(db, checked.report);
    }
    scheduleAssessment(db, checked.report.id);
    return jsonText(receipt);
  } catch (err) {
    return unavailable("/api/report", err);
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
