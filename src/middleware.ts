import { NextResponse, type NextRequest } from "next/server";

// Gives every /api request an id (X-Request-Id), on the request the route handler sees and on the response.
// A caller-supplied id is kept only if it is a short safe token, so a log line can never be forged or
// split by a header value. It adds no cache header: /api stays uncached (invariant 5).

export const REQUEST_ID_HEADER = "x-request-id";
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

// S3 (SPEC §3): routes retired with the verifier PIN and the public incident feed answer 410 Gone with a reason, so an
// old client learns to stop instead of guessing from a bare 404. Kept here so no route file has to exist for them.
const RETIRED: [RegExp, string][] = [
  [/^\/api\/(reports|verify|alert|assess)(\/|$)/, "retired with the verifier PIN; coordinators use /api/ops/*"],
  [/^\/api\/incidents(\/|$)/, "retired: incident data is for signed-in coordinators at /api/ops/incidents"],
  [/^\/api\/hazards(\/|$)/, "retired: hazards are for signed-in coordinators at /api/ops/hazards"],
];

export function middleware(req: NextRequest) {
  const incoming = req.headers.get(REQUEST_ID_HEADER);
  const id = incoming !== null && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
  const retired = RETIRED.find(([re]) => re.test(req.nextUrl.pathname));
  if (retired) {
    return NextResponse.json({ error: "gone", reason: retired[1] }, { status: 410, headers: { "Cache-Control": "no-store", [REQUEST_ID_HEADER]: id } });
  }
  const headers = new Headers(req.headers);
  headers.set(REQUEST_ID_HEADER, id);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set(REQUEST_ID_HEADER, id);
  return res;
}

export const config = { matcher: ["/api/:path*"] };
