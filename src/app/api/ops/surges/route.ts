import { areaById } from "@/lib/areas";
import { getDb } from "@/lib/db";
import { badRequest, json, methodNotAllowed } from "@/lib/http";
import { opsRoute } from "@/lib/ops-http";
import { SURGE_RULE, surgesFor } from "@/lib/surge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// M-E (owner, 7 Nov 2026): GET /api/ops/surges?area=<id>: the unusual SOS surges in that area now, with the rule.
// Coordinators only; it reads, never writes.
export async function GET(req: Request) {
  return opsRoute(req, "/api/ops/surges", false, async (actor) => {
    const area = areaById(new URL(req.url).searchParams.get("area") ?? "");
    if (!area) return badRequest("area: a known area id");
    return json({ area: area.id, rule: SURGE_RULE, surges: surgesFor(getDb(), actor, area, Date.now()) });
  });
}
export const POST = methodNotAllowed("GET");
