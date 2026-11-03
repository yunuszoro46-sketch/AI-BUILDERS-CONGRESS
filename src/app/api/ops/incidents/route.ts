import { json, methodNotAllowed } from "@/lib/http";
import { getDb } from "@/lib/db";
import { listIncidents } from "@/lib/incidents";
import { opsRoute } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S2: the coordinator's work list (merged incidents left out; reopened first).
export async function GET(req: Request) {
  return opsRoute(req, "/api/ops/incidents", false, (actor) => json({ as_of: new Date().toISOString(), incidents: listIncidents(getDb(), actor) }));
}
export const POST = methodNotAllowed("GET");
