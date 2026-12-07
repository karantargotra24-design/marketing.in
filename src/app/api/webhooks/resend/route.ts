import { verifySvix } from "@/lib/signatures";
import { log } from "@/lib/log";
import { processResendEvent } from "@/services/messaging";

export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await req.text();
  const ok = verifySvix(raw, { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") }, secret);
  if (!ok) return Response.json({ error: "Invalid signature" }, { status: 401 });
  try { return Response.json({ ok: true, ...(await processResendEvent(JSON.parse(raw))) }); }
  catch (e) { await log.error("webhook.resend", e); return Response.json({ ok: false }, { status: 500 }); }
}
