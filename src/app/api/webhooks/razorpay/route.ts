import { verifyRazorpay } from "@/lib/signatures";
import { log } from "@/lib/log";
import { processRazorpayEvent } from "@/services/billing";

export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  const raw = await req.text();
  if (!verifyRazorpay(raw, req.headers.get("x-razorpay-signature"), secret)) return Response.json({ error: "Invalid signature" }, { status: 401 });
  const eventId = req.headers.get("x-razorpay-event-id");
  if (!eventId) return Response.json({ error: "Missing event id" }, { status: 400 });
  try { return Response.json({ ok: true, ...(await processRazorpayEvent(eventId, JSON.parse(raw))) }); }
  catch (e) { await log.error("webhook.razorpay", e); return Response.json({ ok: false }, { status: 500 }); }
}
