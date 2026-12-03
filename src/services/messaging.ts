import "server-only";
import { DISABLED_DETAIL, isProviderDisabled } from "@/integrations/state";
import crypto from "node:crypto";
import { asSystem, type Tx } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import { addActivity, insertLead } from "@/db/crm";
import { hasEnv } from "@/lib/env";
import { log } from "@/lib/log";

export type SendResult = { status: "ok" | "failed" | "skipped"; detail: string; messageId?: string };
type LeadRow = { id: string; agency_id: string; client_id: string; name: string; phone: string | null; email: string | null;
  whatsapp_opt_in: boolean; whatsapp_opted_out_at: Date | null; last_inbound_whatsapp_at: Date | null; email_opted_out_at: Date | null };

export const GRAPH_BASE = () => process.env.META_GRAPH_BASE || "https://graph.facebook.com/v26.0";
export const whatsappConfigured = () => hasEnv("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID");
export const emailConfigured = () => hasEnv("RESEND_API_KEY", "EMAIL_FROM");
const digits = (p: string | null) => (p ?? "").replace(/\D/g, "");
export const toE164India = (p: string | null) => { const d = digits(p); return d.length === 10 ? `91${d}` : d.length >= 11 ? d : null; };
const WINDOW_MS = 24 * 3600 * 1000;

async function loadLead(tx: Tx, leadId: string) {
  const [l] = await tx<LeadRow[]>`select id, agency_id, client_id, name, phone, email, whatsapp_opt_in, whatsapp_opted_out_at, last_inbound_whatsapp_at, email_opted_out_at
    from agency.leads where id = ${leadId}`;
  return l ?? null;
}
async function record(tx: Tx, m: { agencyId: string; clientId: string | null; leadId: string | null; channel: "whatsapp" | "email"; direction: "inbound" | "outbound";
  kind: string; to?: string | null; from?: string | null; template?: string | null; body?: string | null; providerId?: string | null; status: string; error?: string | null;
  triggeredBy: string; userId?: string | null }) {
  const [r] = await tx<{ id: string }[]>`insert into agency.messages (agency_id, client_id, lead_id, channel, direction, kind, to_addr, from_addr, template, body, provider_message_id, status, error, triggered_by, user_id)
    values (${m.agencyId}, ${m.clientId}, ${m.leadId}, ${m.channel}, ${m.direction}, ${m.kind}, ${m.to ?? null}, ${m.from ?? null}, ${m.template ?? null}, ${m.body?.slice(0, 8000) ?? null},
            ${m.providerId ?? null}, ${m.status}, ${m.error?.slice(0, 1000) ?? null}, ${m.triggeredBy}, ${m.userId ?? null})
    on conflict (provider_message_id) do nothing returning id`;
  return r?.id;
}

/** Pure policy check (unit-tested): may we send this WhatsApp message to this lead now? */
export function whatsappPolicy(l: Pick<LeadRow, "phone" | "whatsapp_opt_in" | "whatsapp_opted_out_at" | "last_inbound_whatsapp_at">, kind: "template" | "text", now = Date.now()): string | null {
  if (!toE164India(l.phone)) return "Lead has no valid phone number";
  if (l.whatsapp_opted_out_at) return "Contact opted out of WhatsApp";
  if (kind === "text") {
    const last = l.last_inbound_whatsapp_at ? new Date(l.last_inbound_whatsapp_at).getTime() : 0;
    if (now - last > WINDOW_MS) return "Outside the 24-hour customer service window: send an approved template instead";
  } else if (!l.whatsapp_opt_in) return "No WhatsApp opt-in recorded for this contact";
  return null;
}

/** Sends a WhatsApp template or session text via the Cloud API, enforcing consent and the 24h window. */
export async function sendWhatsApp(leadId: string, msg: { kind: "template"; template: string; language: string } | { kind: "text"; text: string },
  by: { triggeredBy: "user" | "automation"; userId?: string | null }): Promise<SendResult> {
  return asSystem(async (tx) => {
    const l = await loadLead(tx, leadId);
    if (!l) return { status: "failed", detail: "Lead not found" };
    const base = { agencyId: l.agency_id, clientId: l.client_id, leadId: l.id, channel: "whatsapp" as const, direction: "outbound" as const, kind: msg.kind,
      to: toE164India(l.phone), template: msg.kind === "template" ? msg.template : null, body: msg.kind === "text" ? msg.text : null, triggeredBy: by.triggeredBy, userId: by.userId };
    const planBlock = await featureBlock(tx, l.client_id, "whatsapp");
    if (planBlock) { await record(tx, { ...base, status: "skipped", error: planBlock }); return { status: "skipped", detail: planBlock }; }
    if (!whatsappConfigured()) { await record(tx, { ...base, status: "skipped", error: "WhatsApp not connected" }); return { status: "skipped", detail: "WhatsApp not connected (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID)" }; }
    if (await isProviderDisabled(l.agency_id, "whatsapp", tx)) { await record(tx, { ...base, status: "skipped", error: DISABLED_DETAIL.whatsapp }); return { status: "skipped", detail: DISABLED_DETAIL.whatsapp }; }
    const blocked = whatsappPolicy(l, msg.kind);
    if (blocked) { await record(tx, { ...base, status: "skipped", error: blocked }); return { status: "skipped", detail: blocked }; }
    const payload = msg.kind === "template"
      ? { messaging_product: "whatsapp", to: base.to, type: "template", template: { name: msg.template, language: { code: msg.language } } }
      : { messaging_product: "whatsapp", to: base.to, type: "text", text: { body: msg.text.slice(0, 4096), preview_url: false } };
    try {
      const res = await fetch(`${GRAPH_BASE()}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, { method: "POST", signal: AbortSignal.timeout(10000),
        headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
      const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
      if (!res.ok || !json.messages?.[0]?.id) {
        const err = `WhatsApp API ${res.status}${json.error?.code ? ` (code ${json.error.code})` : ""}: ${json.error?.message ?? "unknown error"}`;
        await record(tx, { ...base, status: "failed", error: err });
        return { status: "failed", detail: err };
      }
      await record(tx, { ...base, providerId: json.messages[0].id, status: "sent" });
      await addActivity(tx, { agencyId: l.agency_id, clientId: l.client_id, leadId: l.id, type: "whatsapp",
        body: msg.kind === "template" ? `WhatsApp template "${msg.template}" sent` : `WhatsApp: ${msg.text}`, actorType: by.triggeredBy === "user" ? "user" : "system", userId: by.userId });
      return { status: "ok", detail: "Accepted by WhatsApp", messageId: json.messages[0].id };
    } catch (e) {
      await record(tx, { ...base, status: "failed", error: "Network error reaching WhatsApp" });
      await log.error("whatsapp.send", e, { agencyId: l.agency_id });
      return { status: "failed", detail: "Could not reach WhatsApp API" };
    }
  });
}

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
type WaPayload = { entry?: { changes?: { field?: string; value?: {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: { from: string; id: string; timestamp?: string; type?: string; text?: { body?: string }; button?: { text?: string }; interactive?: unknown }[];
  statuses?: { id: string; status: string; errors?: { code?: number; title?: string; message?: string }[] }[];
} }[] }[] };

/**
 * Processes a verified WhatsApp webhook: inbound messages (create/attach lead, opt-in/opt-out keywords,
 * open the 24h window) and delivery statuses (forward-only). Idempotent on provider message id.
 */
export async function processWhatsAppWebhook(p: WaPayload): Promise<{ inbound: number; statuses: number; newLeads: string[]; agencyId: string | null }> {
  const out = { inbound: 0, statuses: 0, newLeads: [] as string[], agencyId: null as string | null };
  const inboundClient = process.env.WHATSAPP_INBOUND_CLIENT_ID;
  for (const entry of p.entry ?? []) for (const ch of entry.changes ?? []) {
    const v = ch.value; if (!v) continue;
    if (process.env.WHATSAPP_PHONE_NUMBER_ID && v.metadata?.phone_number_id && v.metadata.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID) continue;
    for (const s of v.statuses ?? []) {
      await asSystem(async (tx) => {
        const [m] = await tx<{ id: string; status: string; agency_id: string }[]>`select id, status, agency_id from agency.messages where provider_message_id = ${s.id}`;
        if (!m || (RANK[s.status] ?? -1) <= (RANK[m.status] ?? -1)) return;
        const err = s.errors?.[0] ? `${s.errors[0].code ?? ""} ${s.errors[0].title ?? s.errors[0].message ?? ""}`.trim() : null;
        await tx`update agency.messages set status = ${s.status}, error = coalesce(${err}, error) where id = ${m.id}`;
        out.statuses++; out.agencyId = m.agency_id;
      });
    }
    for (const msg of v.messages ?? []) {
      const text = msg.text?.body ?? msg.button?.text ?? `[${msg.type ?? "message"}]`;
      const name = v.contacts?.find((c) => c.wa_id === msg.from)?.profile?.name ?? `WhatsApp +${msg.from}`;
      await asSystem(async (tx) => {
        const last10 = msg.from.slice(-10);
        const [lead] = await tx<{ id: string; agency_id: string; client_id: string }[]>`
          select id, agency_id, client_id from agency.leads where right(regexp_replace(coalesce(phone,''), '\\D', '', 'g'), 10) = ${last10}
          ${inboundClient ? tx`and client_id = ${inboundClient}` : tx``} order by created_at desc limit 1`;
        let target = lead;
        if (!target) {
          if (!inboundClient) { await log.error("whatsapp.inbound", "Unknown sender and WHATSAPP_INBOUND_CLIENT_ID not set", { from: msg.from.slice(0, 4) + "…" }); return; }
          const [c] = await tx<{ agency_id: string }[]>`select agency_id from agency.clients where id = ${inboundClient}`;
          if (!c) return;
          const id = await insertLead(tx, c.agency_id, { clientId: inboundClient, name: name.slice(0, 120), phone: `+${msg.from}`, email: null, city: null, source: "whatsapp", interest: null, budget: null, ownerId: null });
          target = { id, agency_id: c.agency_id, client_id: inboundClient };
          out.newLeads.push(id);
        }
        const inserted = await record(tx, { agencyId: target.agency_id, clientId: target.client_id, leadId: target.id, channel: "whatsapp", direction: "inbound",
          kind: msg.type === "text" ? "text" : "other", from: msg.from, body: text, providerId: msg.id, status: "received", triggeredBy: "contact" });
        if (!inserted) return; // duplicate delivery
        const kw = text.trim().toUpperCase();
        const optOut = ["STOP", "UNSUBSCRIBE", "STOP ALL"].includes(kw), optIn = kw === "START";
        // A contact messaging us first counts as opt-in to replies; STOP opts out, START opts back in.
        await tx`update agency.leads set last_inbound_whatsapp_at = now(), last_contacted_at = now(), whatsapp_opt_in = ${!optOut},
                   whatsapp_opt_in_source = coalesce(whatsapp_opt_in_source, 'inbound WhatsApp message'),
                   whatsapp_opted_out_at = ${optOut ? tx`now()` : optIn ? tx`null` : tx`whatsapp_opted_out_at`} where id = ${target.id}`;
        await addActivity(tx, { agencyId: target.agency_id, clientId: target.client_id, leadId: target.id, type: "whatsapp",
          body: optOut ? "Contact opted out of WhatsApp (STOP)" : `WhatsApp from contact: ${text}`, actorType: "system" });
        out.inbound++; out.agencyId = target.agency_id;
      });
    }
  }
  return out;
}

// ---------- Email (Resend) ----------
export function unsubscribeToken(leadId: string) {
  return crypto.createHmac("sha256", process.env.SESSION_SECRET ?? "").update(`unsub:${leadId}`).digest("base64url").slice(0, 32);
}
export function unsubscribeUrl(leadId: string) {
  return `${process.env.APP_URL ?? ""}/api/unsubscribe?l=${leadId}&t=${unsubscribeToken(leadId)}`;
}

export async function sendEmail(leadId: string, subject: string, text: string, by: { triggeredBy: "user" | "automation"; userId?: string | null }): Promise<SendResult> {
  return asSystem(async (tx) => {
    const l = await loadLead(tx, leadId);
    if (!l) return { status: "failed", detail: "Lead not found" };
    const base = { agencyId: l.agency_id, clientId: l.client_id, leadId: l.id, channel: "email" as const, direction: "outbound" as const, kind: "email", to: l.email,
      template: subject.slice(0, 120), body: text, triggeredBy: by.triggeredBy, userId: by.userId };
    const planBlock = await featureBlock(tx, l.client_id, "email");
    if (planBlock) { await record(tx, { ...base, status: "skipped", error: planBlock }); return { status: "skipped", detail: planBlock }; }
    if (!emailConfigured()) { await record(tx, { ...base, status: "skipped", error: "Email not connected" }); return { status: "skipped", detail: "Email not connected (RESEND_API_KEY, EMAIL_FROM)" }; }
    if (await isProviderDisabled(l.agency_id, "email", tx)) { await record(tx, { ...base, status: "skipped", error: DISABLED_DETAIL.email }); return { status: "skipped", detail: DISABLED_DETAIL.email }; }
    if (!l.email) { await record(tx, { ...base, status: "skipped", error: "No email address" }); return { status: "skipped", detail: "Lead has no email address" }; }
    if (l.email_opted_out_at) { await record(tx, { ...base, status: "skipped", error: "Unsubscribed" }); return { status: "skipped", detail: "Contact unsubscribed from email" }; }
    const unsub = unsubscribeUrl(l.id);
    const body = `${text.replaceAll("{{name}}", l.name)}\n\n—\nTo stop these emails: ${unsub}`;
    try {
      const res = await fetch(`${process.env.RESEND_API_BASE || "https://api.resend.com"}/emails`, { method: "POST", signal: AbortSignal.timeout(10000),
        headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [l.email], subject, text: body,
          headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }) });
      const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok || !json.id) { const err = `Resend ${res.status}: ${json.message ?? "error"}`; await record(tx, { ...base, status: "failed", error: err }); return { status: "failed", detail: err }; }
      await record(tx, { ...base, providerId: json.id, status: "sent" });
      await addActivity(tx, { agencyId: l.agency_id, clientId: l.client_id, leadId: l.id, type: "email", body: `Email sent: ${subject}`, actorType: by.triggeredBy === "user" ? "user" : "system", userId: by.userId });
      return { status: "ok", detail: "Accepted by Resend", messageId: json.id };
    } catch (e) {
      await record(tx, { ...base, status: "failed", error: "Network error reaching Resend" });
      await log.error("email.send", e, { agencyId: l.agency_id });
      return { status: "failed", detail: "Could not reach Resend" };
    }
  });
}

/** Resend delivery events (already signature-verified). */
export async function processResendEvent(e: { type?: string; data?: { email_id?: string; bounce?: { message?: string } } }) {
  const map: Record<string, string> = { "email.sent": "sent", "email.delivered": "delivered", "email.bounced": "bounced", "email.complained": "complained", "email.failed": "failed" };
  const status = map[e.type ?? ""]; const id = e.data?.email_id;
  if (!status || !id) return { updated: 0 };
  return asSystem(async (tx) => {
    const rows = await tx<{ lead_id: string | null }[]>`update agency.messages set status = ${status}, error = ${e.data?.bounce?.message ?? null}
      where provider_message_id = ${id} and channel = 'email' returning lead_id`;
    if ((status === "bounced" || status === "complained") && rows[0]?.lead_id)
      await tx`update agency.leads set email_opted_out_at = coalesce(email_opted_out_at, now()) where id = ${rows[0].lead_id}`;
    return { updated: rows.length };
  });
}
