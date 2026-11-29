import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/api/webhooks", "/api/cron", "/api/health", "/_next", "/favicon"];

/** Cheap gate: no session cookie → login. The real session check runs on the server for every page. */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/" || PUBLIC.some((p) => path.startsWith(p))) return NextResponse.next();
  if (!request.cookies.get("sm_sid")) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const url = new URL("/login", request.url);
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  return NextResponse.next(); // security headers are set for every route in next.config.ts
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
