import crypto from "node:crypto";
import { verifyMeta } from "@/lib/signatures";
import { log } from "@/lib/log";
import { rateLimit } from "@/lib/rateLimit";
import { processWhatsAppWebhook } from "@/services/messaging";
import { beginWebhookEvent, finishWebhookEvent, logRejectedWebhook } from "@/services/whatsapp";
import { runAutomations } from "@/services/automationEngine";

/** Meta webhook verification handshake (constant-time token compare). */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  const given = sp.get("hub.verify_token") ?? "";
  if (!rateLimit("wh:whatsapp:verify", 30, 60_000).ok) return new Response("Too many requests", { status: 429 });
  if (!expected || sp.get("hub.mode") !== "subscribe" || given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected)))
    return new Response("Forbidden", { status: 403 });
  const challenge = sp.get("hub.challenge") ?? "";
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(challenge)) return new Response("Bad challenge", { status: 400 });
  return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
}

/**
 * Inbound messages + delivery statuses. Order: rate limit → size cap → signature on the raw body → payload-level
 * de-duplication (Meta retries) → processing (message-level de-duplication too) → automations. Non-2xx makes Meta retry.
 */
export async function POST(req: Request) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  if (!rateLimit("wh:whatsapp", 600, 60_000).ok) return Response.json({ error: "Too many requests" }, { status: 429 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 1_000_000) return Response.json({ error: "Too large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return Response.json({ error: "Too large" }, { status: 413 });
  if (!verifyMeta(raw, req.headers.get("x-hub-signature-256"), secret)) {
    await logRejectedWebhook(req.headers.get("x-hub-signature-256") ? "Invalid signature" : "Missing signature");
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }
  let payload: Parameters<typeof processWhatsAppWebhook>[0];
  try { payload = JSON.parse(raw); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (payload?.object && payload.object !== "whatsapp_business_account") return Response.json({ ok: true, ignored: true });
  const ev = await beginWebhookEvent(raw);
  if (ev.duplicate) return Response.json({ ok: true, duplicate: true });
  try {
    const r = await processWhatsAppWebhook(payload);
    await finishWebhookEvent(ev.key, "processed", r.agencyId, { inbound: r.inbound, statuses: r.statuses, new_leads: r.newLeads.length, ignored: r.ignored });
    if (r.agencyId) {
      for (const id of r.newLeads) await runAutomations({ agencyId: r.agencyId, trigger: "lead.created", leadId: id });
      for (const id of r.inboundLeads) await runAutomations({ agencyId: r.agencyId, trigger: "whatsapp.received", leadId: id });
    }
    return Response.json({ ok: true, inbound: r.inbound, statuses: r.statuses });
  } catch (e) {
    await finishWebhookEvent(ev.key, "error", null, {}, e instanceof Error ? e.message : "processing failed").catch(() => {});
    await log.error("webhook.whatsapp", e);
    return Response.json({ ok: false }, { status: 500 }); // Meta retries on non-2xx
  }
}
