import { areaById } from "@/lib/areas";
import { getDb } from "@/lib/db";
import { floodBoard } from "@/lib/flood-board";
import { badRequest, json, methodNotAllowed } from "@/lib/http";
import { opsRoute } from "@/lib/ops-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S9a part 1 (Plan v10; invariant 11): the flood risk layer for /ops. ?area=<id>&mode=live|replay. Coordinators only.
// No forecast and no kept copy: 503 forecast_unavailable (never an empty "no risk" map). No saved replay: 404.
export async function GET(req: Request) {
  return opsRoute(req, "/api/ops/flood", false, async (actor) => {
    const q = new URL(req.url).searchParams;
    const area = areaById(q.get("area") ?? "");
    const mode = q.get("mode");
    if (!area) return badRequest("area: a known area id");
    if (mode !== "live" && mode !== "replay") return badRequest("mode: live or replay");
    const b = await floodBoard(getDb(), actor, area, mode);
    if ("error" in b) return json(b, b.error === "no_replay" ? 404 : 503);
    return json(b);
  });
}
export const POST = methodNotAllowed("GET");
