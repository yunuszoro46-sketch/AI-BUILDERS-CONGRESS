import { json, methodNotAllowed, optionsHandler } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Liveness: the process is up and answering. It never opens the database, so it stays 200 while storage is
// broken; use /api/ready to ask whether the gateway can do its job.
export async function GET() {
  return json({ status: "ok" });
}

const notAllowed = methodNotAllowed("GET, HEAD, OPTIONS");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = optionsHandler("GET, HEAD, OPTIONS");
