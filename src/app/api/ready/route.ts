import { getDb, SCHEMA_VERSION } from "@/lib/db";
import { assertGraphReady } from "@/lib/graph-edges";
import { json, methodNotAllowed, optionsHandler, unavailable } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Readiness: the database opens, answers a query, is the schema version this code expects, and the ward graph loads. Any failure is
// 503 {status: "not_ready"} with only the error code logged (the same line every 503 uses); no path or message
// reaches the client.
export async function GET() {
  try {
    const db = getDb();
    db.prepare("select 1").get();
    const version = db.pragma("user_version", { simple: true }) as number;
    if (version !== SCHEMA_VERSION) throw Object.assign(new Error("schema mismatch"), { code: "QS_OLD_SCHEMA" });
    assertGraphReady(); // hazard reports need the ward graph
    return json({ status: "ready", schema_version: version });
  } catch (err) {
    const res = unavailable("/api/ready", err);
    return new Response(JSON.stringify({ status: "not_ready" }), { status: 503, headers: res.headers });
  }
}

const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
