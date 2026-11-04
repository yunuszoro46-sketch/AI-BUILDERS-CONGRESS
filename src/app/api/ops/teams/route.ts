import { getDb } from "@/lib/db";
import { json, methodNotAllowed } from "@/lib/http";
import { listTeams } from "@/lib/missions";
import { opsRoute } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S6: the simulated teams a coordinator can request, with how many active missions each has.
export async function GET(req: Request) {
  return opsRoute(req, "/api/ops/teams", false, (actor) => json({ teams: listTeams(getDb(), actor) }));
}
export const POST = methodNotAllowed("GET");
