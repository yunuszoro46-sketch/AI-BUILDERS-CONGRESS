import { getDb } from "@/lib/db";
import { badRequest, jsonText, methodNotAllowed, optionsHandler, readJsonBody, unavailable } from "@/lib/http";
import { saveReport } from "@/lib/reports";
import { validateReport } from "@/lib/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Phone -> gateway. Idempotent on `id`: a repeat returns the original receipt byte-for-byte.
// Bad input is 400 with a reason. A storage fault is 503, never 500 (see http.ts).
export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    if (!body.ok) return badRequest(body.reason, "invalid_report");
    const checked = validateReport(body.value);
    if (!checked.ok) return badRequest(checked.reason, "invalid_report");
    return jsonText(saveReport(getDb(), checked.report));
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
