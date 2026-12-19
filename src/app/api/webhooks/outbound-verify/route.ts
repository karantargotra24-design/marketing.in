import { outboundSecret, verifySignature } from "@/integrations/webhookSigning";
import { clientIp } from "@/services/auth";
import { rateLimit } from "@/lib/rateLimit";

/**
 * Built-in receiver for the "Send test webhook" check: verifies X-ScapeOS-Signature exactly as an external receiver should.
 * Stores nothing and echoes nothing from the request. 503 when no secret is configured, 401 on any signature problem.
 */
export async function POST(req: Request) {
  const rl = rateLimit(`whverify:${await clientIp()}`, 30, 60_000);
  if (!rl.ok) return Response.json({ verified: false, error: "Too many requests" }, { status: 429, headers: { "retry-after": String(rl.retryAfterSec) } });
  const secret = outboundSecret();
  if (!secret) return Response.json({ verified: false, error: "Signing secret not configured" }, { status: 503 });
  if (Number(req.headers.get("content-length") ?? 0) > 50_000) return Response.json({ verified: false, error: "Body too large" }, { status: 413 });
  const raw = await req.text();
  const r = verifySignature(secret, req.headers.get("x-scapeos-timestamp"), req.headers.get("x-scapeos-signature"), raw);
  if (!r.ok) return Response.json({ verified: false, error: r.reason }, { status: 401 });
  return Response.json({ verified: true });
}
