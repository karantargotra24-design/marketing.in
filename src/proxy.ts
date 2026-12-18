import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/f/", "/login", "/setup", "/forgot-password", "/reset-password", "/api/webhooks", "/api/cron", "/api/health", "/api/unsubscribe", "/_next", "/favicon"];

/** Per-request nonce CSP: only scripts Next.js renders with this nonce (and what they load) can run. */
function csp(nonce: string, frameable = false) {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'", "base-uri 'self'", frameable ? "frame-ancestors 'self' https:" : "frame-ancestors 'none'", "form-action 'self'", "object-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // inline style attributes (chart widths); no user-controlled CSS
    "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isPublic = path === "/" || PUBLIC.some((p) => path.startsWith(p));
  // Cheap gate: no session cookie → login. The real session check runs on the server for every page.
  if (!isPublic && !request.cookies.get("sm_sid")) {
    if (path.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const url = new URL(path === "/portal" || path.startsWith("/portal/") ? "/login/client" : "/login/admin", request.url);
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (path.startsWith("/api/")) return NextResponse.next();
  const nonce = btoa(crypto.randomUUID()); // web-standard (runs on Node and on edge runtimes)
  // Public lead forms (/f/…) may be embedded on clients' HTTPS websites; they carry no signed-in state. Everything else: never framed.
  const policy = csp(nonce, path.startsWith("/f/"));
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", policy);
  return res;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico).*)", missing: [{ type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }] }],
};
