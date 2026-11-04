import { getDb } from "@/lib/db";
import { json, methodNotAllowed } from "@/lib/http";
import { listMissions } from "@/lib/missions";
import { opsRoute } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S6: missions for the signed-in person: a coordinator sees all; a field responder only their own team's (missions.ts).
export async function GET(req: Request) {
  return opsRoute(req, "/api/ops/missions", false, (actor) => json({ as_of: new Date().toISOString(), missions: listMissions(getDb(), actor) }));
}
export const POST = methodNotAllowed("GET");
