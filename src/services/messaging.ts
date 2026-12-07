import "server-only";
import { EMAIL_SETUP_HINT, emailConfigured, sendMail } from "@/integrations/mailer";
import { DISABLED_DETAIL, isProviderDisabled } from "@/integrations/state";
import crypto from "node:crypto";
import { asSystem, type Tx } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import { addActivity, insertLead, insertTask } from "@/db/crm";
import { DEFAULT_WA_SETTINGS, explainGraphError, modeBlock, optKeyword, parseInbound, toE164, type WaSettings } from "@/lib/whatsappRules";
import { hasEnv } from "@/lib/env";
import { log } from "@/lib/log";

export type SendResult = { status: "ok" | "failed" | "skipped"; detail: string; messageId?: string };
type LeadRow = { id: string; agency_id: string; client_id: string; name: string; phone: string | null; email: string | null; owner_id: string | null;
  whatsapp_opt_in: boolean; whatsapp_opted_out_at: Date | null; last_inbound_whatsapp_at: Date | null; email_opted_out_at: Date | null };

export const GRAPH_BASE = () => process.env.META_GRAPH_BASE || "https://graph.facebook.com/v26.0";
export const whatsappConfigured = () => hasEnv("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID");
export { emailConfigured };
/** Kept for existing callers; see toE164 for the rules. */
export const toE164India = (p: string | null) => toE164(p);
const WINDOW_MS = 24 * 3600 * 1000;
export const REPLY_TASK = "Reply on WhatsApp";

async function loadLead(tx: Tx, leadId: string) {
  const [l] = await tx<LeadRow[]>`select id, agency_id, client_id, name, phone, email, owner_id, whatsapp_opt_in, whatsapp_opted_out_at, last_inbound_whatsapp_at, email_opted_out_at
    from agency.leads where id = ${leadId}`;
  return l ?? null;
}
export async function loadWaSettings(tx: Tx, agencyId: string): Promise<WaSettings> {
  const [s] = await tx<WaSettings[]>`select mode, test_recipients, waba_id, production_approved_at from agency.whatsapp_settings where agency_id = ${agencyId}`;
  return s ?? DEFAULT_WA_SETTINGS;
}
export async function record(tx: Tx, m: { agencyId: string; clientId: string | null; leadId: string | null; channel: "whatsapp" | "email"; direction: "inbound" | "outbound";
  kind: string; to?: string | null; from?: string | null; template?: string | null; body?: string | null; providerId?: string | null; status: string; error?: string | null;
  triggeredBy: string; userId?: string | null; mediaType?: string | null; mediaId?: string | null }) {
  const [r] = await tx<{ id: string }[]>`insert into agency.messages (agency_id, client_id, lead_id, channel, direction, kind, to_addr, from_addr, template, body, provider_message_id, status, error, triggered_by, user_id, media_type, media_id)
    values (${m.agencyId}, ${m.clientId}, ${m.leadId}, ${m.channel}, ${m.direction}, ${m.kind}, ${m.to ?? null}, ${m.from ?? null}, ${m.template ?? null}, ${m.body?.slice(0, 8000) ?? null},
            ${m.providerId ?? null}, ${m.status}, ${m.error?.slice(0, 1000) ?? null}, ${m.triggeredBy}, ${m.userId ?? null}, ${m.mediaType ?? null}, ${m.mediaId ?? null})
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

export type WaMessage = { kind: "template"; template: string; language: string } | { kind: "text"; text: string };
const payloadFor = (to: string, msg: WaMessage) => msg.kind === "template"
  ? { messaging_product: "whatsapp", to, type: "template", template: { name: msg.template, language: { code: msg.language } } }
  : { messaging_product: "whatsapp", to, type: "text", text: { body: msg.text.slice(0, 4096), preview_url: false } };

/** One Cloud API send. Never throws; the error text names the Graph code and its meaning, never the token. */
export async function postWhatsApp(to: string, msg: WaMessage): Promise<{ ok: true; id: string } | { ok: false; error: string; network?: boolean }> {
  try {
    const res = await fetch(`${GRAPH_BASE()}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!.trim())}/messages`, { method: "POST", signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN!.trim()}`, "content-type": "application/json" }, body: JSON.stringify(payloadFor(to, msg)) });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number; error_data?: { details?: string } } };
    if (res.ok && json.messages?.[0]?.id) return { ok: true, id: json.messages[0].id };
    const code = json.error?.code, why = explainGraphError(code);
    return { ok: false, error: `WhatsApp API ${res.status}${code != null ? ` (code ${code})` : ""}: ${why ?? json.error?.error_data?.details ?? json.error?.message ?? "unknown error"}`.slice(0, 500) };
  } catch { return { ok: false, error: "Could not reach the WhatsApp API (network error or timeout)", network: true }; }
}

/** Sends a WhatsApp template or session text via the Cloud API, enforcing plan, test/production mode, consent and the 24h window. */
export async function sendWhatsApp(leadId: string, msg: WaMessage, by: { triggeredBy: "user" | "automation"; userId?: string | null }): Promise<SendResult> {
  return asSystem(async (tx) => {
    const l = await loadLead(tx, leadId);
    if (!l) return { status: "failed", detail: "Lead not found" };
    const base = { agencyId: l.agency_id, clientId: l.client_id, leadId: l.id, channel: "whatsapp" as const, direction: "outbound" as const, kind: msg.kind,
      to: toE164India(l.phone), template: msg.kind === "template" ? msg.template : null, body: msg.kind === "text" ? msg.text : null, triggeredBy: by.triggeredBy, userId: by.userId };
    const skip = async (why: string) => { await record(tx, { ...base, status: "skipped", error: why }); return { status: "skipped" as const, detail: why }; };
    const planBlock = await featureBlock(tx, l.client_id, "whatsapp");
    if (planBlock) return skip(planBlock);
    if (!whatsappConfigured()) return skip("WhatsApp not connected (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID)");
    if (await isProviderDisabled(l.agency_id, "whatsapp", tx)) return skip(DISABLED_DETAIL.whatsapp);
    const blocked = whatsappPolicy(l, msg.kind) ?? modeBlock(await loadWaSettings(tx, l.agency_id), base.to, by.triggeredBy);
    if (blocked) return skip(blocked);
    const r = await postWhatsApp(base.to!, msg);
    if (!r.ok) {
      await record(tx, { ...base, status: "failed", error: r.error });
      if (r.network) await log.error("whatsapp.send", r.error, { agencyId: l.agency_id });
      return { status: "failed", detail: r.error };
    }
    await record(tx, { ...base, providerId: r.id, status: "sent" });
    await addActivity(tx, { agencyId: l.agency_id, clientId: l.client_id, leadId: l.id, type: "whatsapp",
      body: msg.kind === "template" ? `WhatsApp template "${msg.template}" sent` : `WhatsApp: ${msg.text}`, actorType: by.triggeredBy === "user" ? "user" : "system", userId: by.userId });
    if (by.triggeredBy === "user") {
      // A person replied: the conversation is handled.
      await tx`update agency.tasks set status = 'done', completed_at = now() where lead_id = ${l.id} and status = 'open' and title = ${REPLY_TASK}`;
      await tx`insert into agency.conversation_state (lead_id, agency_id, client_id, last_read_at) values (${l.id}, ${l.agency_id}, ${l.client_id}, now())
               on conflict (lead_id) do update set last_read_at = now()`;
    }
    return { status: "ok", detail: "Accepted by WhatsApp", messageId: r.id };
  });
}

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };
const STATUS_EVENTS = new Set(["sent", "delivered", "read", "failed", "deleted", "warning"]);
type WaPayload = { object?: string; entry?: { changes?: { field?: string; value?: {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: ({ from: string; id: string; timestamp?: string } & Parameters<typeof parseInbound>[0])[];
  statuses?: { id: string; status: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string }[] }[];
} }[] }[] };
const tsDate = (t?: string) => (t && /^\d{9,11}$/.test(t) ? new Date(Number(t) * 1000) : null);

/**
 * Processes a verified WhatsApp webhook: inbound messages (create/attach lead, opt-in/opt-out keywords, open the 24h window,
 * reopen the conversation, one "Reply on WhatsApp" task) and delivery statuses (history kept; current status forward-only).
 * Idempotent on the provider message id. Contacts are matched only inside the agency that owns the WhatsApp number.
 */
export async function processWhatsAppWebhook(p: WaPayload): Promise<{ inbound: number; statuses: number; newLeads: string[]; inboundLeads: string[]; agencyId: string | null; ignored: number }> {
  const out = { inbound: 0, statuses: 0, newLeads: [] as string[], inboundLeads: [] as string[], agencyId: null as string | null, ignored: 0 };
  const inboundClient = process.env.WHATSAPP_INBOUND_CLIENT_ID || null;
  for (const entry of p.entry ?? []) for (const ch of entry.changes ?? []) {
    const v = ch.value; if (!v || (ch.field && ch.field !== "messages")) { out.ignored++; continue; }
    if (process.env.WHATSAPP_PHONE_NUMBER_ID && v.metadata?.phone_number_id && v.metadata.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID) { out.ignored++; continue; }
    for (const s of v.statuses ?? []) {
      if (!STATUS_EVENTS.has(s.status)) { out.ignored++; continue; }
      await asSystem(async (tx) => {
        const [m] = await tx<{ id: string; status: string; agency_id: string }[]>`select id, status, agency_id from agency.messages where provider_message_id = ${s.id}`;
        if (!m) return;
        const e = s.errors?.[0];
        const err = e ? `${e.code ?? ""} ${explainGraphError(e.code) ?? e.title ?? e.message ?? ""}`.trim().slice(0, 500) : null;
        await tx`insert into agency.message_status_events (agency_id, message_id, status, error, occurred_at) values (${m.agency_id}, ${m.id}, ${s.status}, ${err}, ${tsDate(s.timestamp)})
                 on conflict (message_id, status) do nothing`;
        out.agencyId = m.agency_id;
        if ((RANK[s.status] ?? -1) <= (RANK[m.status] ?? -1)) return; // late "delivered" after "read" etc.
        await tx`update agency.messages set status = ${s.status}, error = coalesce(${err}, error) where id = ${m.id}`;
        out.statuses++;
      });
    }
    for (const msg of v.messages ?? []) {
      if (!msg?.from || !msg.id || !/^\d{6,15}$/.test(msg.from)) { out.ignored++; continue; }
      const parsed = parseInbound(msg);
      const name = v.contacts?.find((c) => c.wa_id === msg.from)?.profile?.name ?? `WhatsApp +${msg.from}`;
      await asSystem(async (tx) => {
        const [owner] = inboundClient ? await tx<{ agency_id: string }[]>`select agency_id from agency.clients where id = ${inboundClient}` : [];
        const last10 = msg.from.slice(-10);
        const [lead] = await tx<{ id: string; agency_id: string; client_id: string; owner_id: string | null }[]>`
          select id, agency_id, client_id, owner_id from agency.leads where right(regexp_replace(coalesce(phone,''), '\\D', '', 'g'), 10) = ${last10}
          ${owner ? tx`and agency_id = ${owner.agency_id}` : tx``}
          order by (client_id = ${inboundClient}) desc nulls last, created_at desc limit 1`;
        let target = lead;
        if (!target) {
          if (!owner) { await log.error("whatsapp.inbound", "Unknown sender and WHATSAPP_INBOUND_CLIENT_ID not set", { from: msg.from.slice(0, 4) + "…" }); return; }
          const id = await insertLead(tx, owner.agency_id, { clientId: inboundClient!, name: name.slice(0, 120), phone: `+${msg.from}`, email: null, city: null, source: "whatsapp", interest: null, budget: null, ownerId: null });
          const [nl] = await tx<{ owner_id: string | null }[]>`select owner_id from agency.leads where id = ${id}`;
          target = { id, agency_id: owner.agency_id, client_id: inboundClient!, owner_id: nl?.owner_id ?? null };
          out.newLeads.push(id);
        }
        const inserted = await record(tx, { agencyId: target.agency_id, clientId: target.client_id, leadId: target.id, channel: "whatsapp", direction: "inbound",
          kind: parsed.kind, from: msg.from, body: parsed.text, providerId: msg.id, status: "received", triggeredBy: "contact", mediaType: parsed.mediaType, mediaId: parsed.mediaId });
        if (!inserted) return; // duplicate delivery
        const kw = optKeyword(parsed.text);
        // A contact messaging us first counts as opt-in to replies; STOP opts out, START opts back in.
        await tx`update agency.leads set last_inbound_whatsapp_at = now(), last_contacted_at = now(), whatsapp_opt_in = ${kw !== "out"},
                   whatsapp_opt_in_source = coalesce(whatsapp_opt_in_source, 'inbound WhatsApp message'),
                   whatsapp_opted_out_at = ${kw === "out" ? tx`now()` : kw === "in" ? tx`null` : tx`whatsapp_opted_out_at`} where id = ${target.id}`;
        const [cs] = await tx<{ assigned_to: string | null }[]>`
          insert into agency.conversation_state (lead_id, agency_id, client_id, status) values (${target.id}, ${target.agency_id}, ${target.client_id}, 'open')
          on conflict (lead_id) do update set status = 'open' returning assigned_to`;
        await addActivity(tx, { agencyId: target.agency_id, clientId: target.client_id, leadId: target.id, type: "whatsapp",
          body: kw === "out" ? "Contact opted out of WhatsApp (STOP)" : `WhatsApp from contact: ${parsed.text}`, actorType: "system" });
        if (kw !== "out") {
          const [open] = await tx<{ id: string }[]>`select id from agency.tasks where lead_id = ${target.id} and status = 'open' and title = ${REPLY_TASK} limit 1`;
          if (!open) await insertTask(tx, { agencyId: target.agency_id, clientId: target.client_id, leadId: target.id, title: REPLY_TASK,
            dueAt: new Date(Date.now() + 3600e3), assigneeId: cs?.assigned_to ?? target.owner_id, priority: "high", createdBy: null });
        }
        out.inbound++; out.agencyId = target.agency_id;
        if (!out.inboundLeads.includes(target.id)) out.inboundLeads.push(target.id);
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
    if (!emailConfigured()) { await record(tx, { ...base, status: "skipped", error: "Email not connected" }); return { status: "skipped", detail: EMAIL_SETUP_HINT }; }
    if (await isProviderDisabled(l.agency_id, "email", tx)) { await record(tx, { ...base, status: "skipped", error: DISABLED_DETAIL.email }); return { status: "skipped", detail: DISABLED_DETAIL.email }; }
    if (!l.email) { await record(tx, { ...base, status: "skipped", error: "No email address" }); return { status: "skipped", detail: "Lead has no email address" }; }
    if (l.email_opted_out_at) { await record(tx, { ...base, status: "skipped", error: "Unsubscribed" }); return { status: "skipped", detail: "Contact unsubscribed from email" }; }
    const unsub = unsubscribeUrl(l.id);
    const body = `${text.replaceAll("{{name}}", l.name)}\n\n—\nTo stop these emails: ${unsub}`;
    const r = await sendMail({ to: l.email, subject, text: body,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
    if (!r.ok) {
      await record(tx, { ...base, status: "failed", error: r.error });
      await log.error("email.send", new Error(r.error), { agencyId: l.agency_id });
      return { status: "failed", detail: r.error };
    }
    await record(tx, { ...base, providerId: r.id.slice(0, 200), status: "sent" });
    await addActivity(tx, { agencyId: l.agency_id, clientId: l.client_id, leadId: l.id, type: "email", body: `Email sent: ${subject}`, actorType: by.triggeredBy === "user" ? "user" : "system", userId: by.userId });
    return { status: "ok", detail: r.provider === "smtp" ? "Accepted by the mail server" : "Accepted by Resend", messageId: r.id };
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
