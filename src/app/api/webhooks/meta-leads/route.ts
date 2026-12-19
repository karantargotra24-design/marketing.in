import crypto from "node:crypto";
import { verifyMeta } from "@/lib/signatures";
import { log } from "@/lib/log";
import { parseLeadgenChanges, processLeadgen } from "@/services/metaLeads";

/** Meta webhook verification handshake: echoes hub.challenge only for the configured verify token. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const expected = process.env.META_LEADS_VERIFY_TOKEN?.trim();
  const given = u.searchParams.get("hub.verify_token") ?? "";
  const ok = Boolean(expected) && u.searchParams.get("hub.mode") === "subscribe" && given.length === expected!.length &&
    crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected!));
  if (!ok) return new Response("Forbidden", { status: 403 });
  return new Response((u.searchParams.get("hub.challenge") ?? "").slice(0, 200), { status: 200, headers: { "content-type": "text/plain" } });
}

/**
 * Page "leadgen" events, signed with X-Hub-Signature-256 (HMAC of the raw body with META_APP_SECRET). Fails closed without the
 * secret. Returns 500 only when a lead could not be fetched for a retryable reason, so Meta re-delivers; duplicates are ignored.
 */
export async function POST(req: Request) {
  const secret = process.env.META_APP_SECRET?.trim();
  if (!secret) return Response.json({ error: "Webhook not configured" }, { status: 503 });
  if (Number(req.headers.get("content-length") ?? 0) > 200_000) return Response.json({ error: "Body too large" }, { status: 413 });
  const raw = await req.text();
  if (!verifyMeta(raw, req.headers.get("x-hub-signature-256"), secret)) return Response.json({ error: "Invalid signature" }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
  const results = [];
  for (const c of parseLeadgenChanges(payload).slice(0, 50)) {
    try { results.push(await processLeadgen(c)); }
    catch (e) { await log.error("webhook.meta-leads", e); results.push({ leadgenId: c.leadgenId, status: "failed", retryable: true }); }
  }
  const retry = results.some((r) => r.status === "failed" && "retryable" in r && r.retryable);
  return Response.json({ ok: !retry, processed: results.map((r) => ({ id: r.leadgenId, status: r.status })) }, { status: retry ? 500 : 200 });
}
