import crypto from "node:crypto";
import { verifyMeta } from "@/lib/signatures";
import { log } from "@/lib/log";
import { rateLimit } from "@/lib/rateLimit";
import { processWhatsAppWebhook } from "@/services/messaging";
import { runAutomations } from "@/services/automationEngine";

/** Meta webhook verification handshake. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  const given = sp.get("hub.verify_token") ?? "";
  if (!expected || sp.get("hub.mode") !== "subscribe" || given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected)))
    return new Response("Forbidden", { status: 403 });
  return new Response(sp.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
}

/** Inbound messages + delivery statuses. Signature checked on the raw body before parsing. */
export async function POST(req: Request) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  if (!rateLimit("wh:whatsapp", 600, 60_000).ok) return Response.json({ error: "Too many requests" }, { status: 429 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return Response.json({ error: "Too large" }, { status: 413 });
  if (!verifyMeta(raw, req.headers.get("x-hub-signature-256"), secret)) return Response.json({ error: "Invalid signature" }, { status: 401 });
  try {
    const r = await processWhatsAppWebhook(JSON.parse(raw));
    for (const id of r.newLeads) if (r.agencyId) await runAutomations({ agencyId: r.agencyId, trigger: "lead.created", leadId: id });
    return Response.json({ ok: true, inbound: r.inbound, statuses: r.statuses });
  } catch (e) {
    await log.error("webhook.whatsapp", e);
    return Response.json({ ok: false }, { status: 500 }); // Meta retries on non-2xx
  }
}
