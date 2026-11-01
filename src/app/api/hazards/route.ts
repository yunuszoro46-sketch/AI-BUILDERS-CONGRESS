import { getDb } from "@/lib/db";
import { json, unavailable } from "@/lib/http";
import { listHazards } from "@/lib/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One row per edge with the strongest state; cleared is omitted. No PIN: every phone reads this.
export async function GET() {
  try {
    return json({ as_of: new Date().toISOString(), hazards: listHazards(getDb()) });
  } catch (err) {
    return unavailable("/api/hazards", err);
  }
}
