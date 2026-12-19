import "server-only";
import dns from "node:dns/promises";
import net from "node:net";

function isPrivate(ip: string) {
  if (net.isIPv6(ip)) return ip === "::1" || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80") || ip.startsWith("::ffff:127.");
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Outbound HTTPS POST with SSRF guard (public hosts only), 8s timeout and no redirects. A string body is sent byte-for-byte (signed payloads). */
export async function postJsonSafely(url: string, body: unknown, headers: Record<string, string> = {}): Promise<{ ok: boolean; status: number; detail: string }> {
  let u: URL;
  try { u = new URL(url); } catch { return { ok: false, status: 0, detail: "Invalid URL" }; }
  if (u.protocol !== "https:") return { ok: false, status: 0, detail: "Only https URLs are allowed" };
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(u.hostname)) return { ok: false, status: 0, detail: "Private hosts are not allowed" };
  try {
    const addrs = net.isIP(u.hostname) ? [u.hostname] : (await dns.lookup(u.hostname, { all: true })).map((a) => a.address);
    if (addrs.some(isPrivate)) return { ok: false, status: 0, detail: "Private network addresses are not allowed" };
  } catch { return { ok: false, status: 0, detail: "Host name does not resolve" }; }
  try {
    const res = await fetch(u, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/json", "user-agent": "ScapeMedia-GrowthOS/1.0", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { ok: res.ok, status: res.status, detail: `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, status: 0, detail: e instanceof Error && e.name === "TimeoutError" ? "Timed out after 8s" : "Network error" };
  }
}
