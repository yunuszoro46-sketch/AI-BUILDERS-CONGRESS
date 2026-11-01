export const dynamic = "force-dynamic";

// T01 stub. T03 replaces this with one row per edge, strongest state.
export async function GET() {
  return Response.json(
    { as_of: new Date().toISOString(), hazards: [] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
