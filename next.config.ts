import type { NextConfig } from "next";

const prod = process.env.NODE_ENV === "production";
// Content-Security-Policy (with a per-request nonce) is set in src/proxy.ts.

const nextConfig: NextConfig = {
  // Hostinger runs Next.js from the standalone server output (single Node process).
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["postgres"],
  // Hostinger serves /_next/static from its own web server, which does not decode "%5B"/"%5D" in paths, so client
  // chunks for dynamic routes (e.g. clients/[id]/page-*.js) return 404 there. Write those file names without brackets.
  webpack(config, { isServer }) {
    if (!isServer) {
      const unbracket = (tpl: unknown) => (typeof tpl === "string" && tpl.includes("[name]")
        ? (pathData: { chunk?: { name?: string | null; id?: string | number | null } }) =>
            tpl.replace("[name]", String(pathData.chunk?.name ?? pathData.chunk?.id ?? "chunk").replace(/\[/g, "_").replace(/\]/g, "_"))
        : tpl);
      config.output.filename = unbracket(config.output.filename);
      config.output.chunkFilename = unbracket(config.output.chunkFilename);
    }
    return config;
  },
  // Friendly portal URLs. The real login pages are /login/admin and /login/client; these just point there
  // (redirects run before src/proxy.ts, so signed-out visitors land on the right portal, query string kept).
  async redirects() {
    return [
      { source: "/admin/login", destination: "/login/admin", permanent: false },
      { source: "/client/login", destination: "/login/client", permanent: false },
    ];
  },
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ...(prod ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
      ],
    }, {
      // Everything except the public lead-form pages (/f/…) refuses framing; those are governed by CSP frame-ancestors.
      source: "/((?!f/).*)",
      headers: [{ key: "X-Frame-Options", value: "DENY" }],
    }];
  },
};

export default nextConfig;
