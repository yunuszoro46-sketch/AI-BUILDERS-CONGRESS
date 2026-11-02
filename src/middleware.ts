import { NextResponse, type NextRequest } from "next/server";

// Gives every /api request an id (X-Request-Id), on the request the route handler sees and on the response.
// A caller-supplied id is kept only if it is a short safe token, so a log line can never be forged or
// split by a header value. It adds no cache header: /api stays uncached (invariant 5).

export const REQUEST_ID_HEADER = "x-request-id";
const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function middleware(req: NextRequest) {
  const incoming = req.headers.get(REQUEST_ID_HEADER);
  const id = incoming !== null && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
  const headers = new Headers(req.headers);
  headers.set(REQUEST_ID_HEADER, id);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set(REQUEST_ID_HEADER, id);
  return res;
}

export const config = { matcher: ["/api/:path*"] };
