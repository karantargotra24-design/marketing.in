import "server-only";
import crypto from "node:crypto";
import { asSystem, type Tx } from "@/db/sql";
import { addActivity, insertTask } from "@/db/crm";
import { AI_SETUP_HINT, chat, modelConfigured } from "@/integrations/ai";
import { DISABLED_DETAIL, isProviderDisabled } from "@/integrations/state";
import { providerOf } from "@/lib/aiModels";
import { hasEnv } from "@/lib/env";
import { explainGraphError, modeBlock, toE164 } from "@/lib/whatsappRules";
import { featureBlock } from "@/services/entitlements";
import { aiQuotaBlock } from "@/services/aiQuota";
import { GRAPH_BASE, loadWaSettings, postWhatsApp, record, whatsappConfigured, whatsappPolicy, type SendResult } from "@/services/messaging";

/**
 * WhatsApp Cloud API operations beyond sending to a lead: diagnostics, test messages, template sync, the webhook event log
 * and AI reply suggestions (drafts only; a person approves every message). Never logs or returns the access token.
 */

// ---------- Graph reads ----------
type GraphResult = { ok: true; json: Record<string, unknown> } | { ok: false; status: number; error: string };
async function graphGet(path: string): Promise<GraphResult> {
  try {
    const res = await fetch(`${GRAPH_BASE()}/${path}`, { headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN!.trim()}` }, signal: AbortSignal.timeout(10000) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: { code?: number; message?: string } };
    if (res.ok) return { ok: true, json };
    const code = json.error?.code;
    return { ok: false, status: res.status, error: `Meta API ${res.status}${code != null ? ` (code ${code})` : ""}: ${explainGraphError(code) ?? json.error?.message ?? "unknown error"}`.slice(0, 400) };
  } catch { return { ok: false, status: 0, error: "Could not reach the Meta Graph API (network error or timeout)" }; }
}

export type PhoneInfo = { display_phone_number?: string; verified_name?: string; quality_rating?: string; code_verification_status?: string; platform_type?: string; throughput?: { level?: string } };
/** Read-only: details of the connected phone number (test numbers show "Test Number" as the name). */
export async function phoneNumberInfo(): Promise<{ ok: true; info: PhoneInfo } | { ok: false; error: string }> {
  if (!whatsappConfigured()) return { ok: false, error: "WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are not set on the server" };
  const r = await graphGet(`${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!.trim())}?fields=display_phone_number,verified_name,quality_rating,code_verification_status,platform_type,throughput`);
  return r.ok ? { ok: true, info: r.json as PhoneInfo } : { ok: false, error: r.error };
}

export const wabaIdFrom = (s: { waba_id: string | null }) => s.waba_id || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || null;

/** Mirrors the WhatsApp account's message templates (name, language, status, body text) into the app. Read-only on Meta. */
export async function syncTemplates(agencyId: string): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  if (!whatsappConfigured()) return { ok: false, error: "WhatsApp is not connected" };
  const waba = wabaIdFrom(await asSystem((tx) => loadWaSettings(tx, agencyId)));
  if (!waba || !/^\d{5,30}$/.test(waba)) return { ok: false, error: "Add the WhatsApp Business Account ID first (Meta → WhatsApp → API Setup)" };
  type T = { name: string; language: string; status: string; category?: string; components?: { type?: string; text?: string }[] };
  const all: T[] = [];
  let path = `${waba}/message_templates?fields=name,language,status,category,components&limit=100`;
  for (let page = 0; page < 5 && path; page++) {
    const r = await graphGet(path);
    if (!r.ok) return { ok: false, error: r.error };
    all.push(...((r.json.data as T[]) ?? []));
    const next = (r.json.paging as { next?: string } | undefined)?.next;
    path = next ? next.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+\//, "") : "";
  }
  await asSystem(async (tx) => {
    for (const t of all) {
      if (!/^[a-z0-9_]{1,512}$/.test(t.name)) continue;
      const body = t.components?.find((c) => c.type === "BODY")?.text?.slice(0, 2000) ?? null;
      await tx`insert into agency.whatsapp_templates (agency_id, name, language, category, status, body, components, synced_at)
               values (${agencyId}, ${t.name}, ${t.language.slice(0, 15)}, ${t.category?.slice(0, 40) ?? null}, ${t.status.slice(0, 40)}, ${body}, ${tx.json((t.components ?? []) as never)}, now())
               on conflict (agency_id, name, language) do update set category = excluded.category, status = excluded.status, body = excluded.body,
                 components = excluded.components, synced_at = now()`;
    }
    // Templates deleted in WhatsApp Manager disappear here too.
    await tx`delete from agency.whatsapp_templates where agency_id = ${agencyId} and synced_at < now() - interval '1 minute'`;
  });
  return { ok: true, count: all.length };
}

/**
 * Sends one test message to an allow-listed number (the owner's own phone). Works in test and production mode, never to
 * anyone else. Uses Meta's pre-approved "hello_world" template unless free text is chosen (needs the number to have
 * messaged the test number within 24 hours).
 */
export async function sendTestMessage(agencyId: string, userId: string, to: string, msg: { kind: "template"; template: string; language: string } | { kind: "text"; text: string }): Promise<SendResult> {
  return asSystem(async (tx) => {
    const s = await loadWaSettings(tx, agencyId);
    const base = { agencyId, clientId: null, leadId: null, channel: "whatsapp" as const, direction: "outbound" as const, kind: msg.kind, to,
      template: msg.kind === "template" ? msg.template : null, body: msg.kind === "text" ? msg.text : "[test message]", triggeredBy: "user", userId };
    if (!s.test_recipients.includes(to)) return { status: "skipped", detail: "Add this number to the test recipients first" };
    if (!whatsappConfigured()) return { status: "skipped", detail: "WhatsApp is not connected (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID)" };
    if (await isProviderDisabled(agencyId, "whatsapp", tx)) return { status: "skipped", detail: DISABLED_DETAIL.whatsapp };
    const r = await postWhatsApp(to, msg);
    if (!r.ok) { await record(tx, { ...base, status: "failed", error: r.error }); return { status: "failed", detail: r.error }; }
    await record(tx, { ...base, providerId: r.id, status: "sent" });
    return { status: "ok", detail: "Accepted by WhatsApp: check the phone, then the delivery status below", messageId: r.id };
  });
}

// ---------- webhook event log ----------
export const eventKey = (raw: string) => crypto.createHash("sha256").update(raw).digest("hex");

/** Records a webhook delivery before processing. Returns "duplicate" when the same payload was already processed. */
export async function beginWebhookEvent(raw: string): Promise<{ key: string; duplicate: boolean }> {
  const key = eventKey(raw);
  const [r] = await asSystem((tx) => tx<{ outcome: string; inserted: boolean }[]>`
    insert into agency.webhook_events (provider, event_key, outcome) values ('whatsapp', ${key}, 'received')
    on conflict (provider, event_key) where outcome <> 'rejected' do update set outcome = case when agency.webhook_events.outcome = 'processed' then 'processed' else 'received' end
    returning outcome, (xmax = 0) as inserted`);
  return { key, duplicate: !r.inserted && r.outcome === "processed" };
}
export async function finishWebhookEvent(key: string, outcome: "processed" | "error", agencyId: string | null, summary: Record<string, number>, error?: string) {
  await asSystem((tx) => tx`update agency.webhook_events set outcome = ${outcome}, agency_id = coalesce(${agencyId}, agency_id), summary = ${tx.json(summary)},
    error = ${error?.slice(0, 500) ?? null}, processed_at = now() where provider = 'whatsapp' and event_key = ${key} and outcome <> 'rejected'`);
}
/** Bad signatures are logged (no payload kept), at most 30 a minute so a flood can't fill the table. */
let rejectedWindow = { start: 0, n: 0 };
export async function logRejectedWebhook(reason: string) {
  const now = Date.now();
  if (now - rejectedWindow.start > 60_000) rejectedWindow = { start: now, n: 0 };
  if (++rejectedWindow.n > 30) return;
  await asSystem((tx) => tx`insert into agency.webhook_events (provider, event_key, outcome, error) values ('whatsapp', ${eventKey(`${now}:${Math.random()}`)}, 'rejected', ${reason})`).catch(() => {});
}

export type WebhookHealth = { last_processed_at: Date | null; last_error_at: Date | null; last_error: string | null; processed_24h: number; duplicates_24h: number; rejected_24h: number; errors_24h: number };
export async function webhookHealth(tx: Tx): Promise<WebhookHealth> {
  const [h] = await tx<WebhookHealth[]>`
    select max(processed_at) filter (where outcome = 'processed') as last_processed_at,
           max(received_at) filter (where outcome = 'error') as last_error_at,
           (select error from agency.webhook_events where provider = 'whatsapp' and outcome in ('error','rejected') order by received_at desc limit 1) as last_error,
           count(*) filter (where outcome = 'processed' and received_at > now() - interval '24 hours')::int as processed_24h,
           count(*) filter (where outcome = 'duplicate' and received_at > now() - interval '24 hours')::int as duplicates_24h,
           count(*) filter (where outcome = 'rejected' and received_at > now() - interval '24 hours')::int as rejected_24h,
           count(*) filter (where outcome = 'error' and received_at > now() - interval '24 hours')::int as errors_24h
      from agency.webhook_events where provider = 'whatsapp'`;
  return h;
}
export async function pruneWebhookEvents() {
  const r = await asSystem((tx) => tx`delete from agency.webhook_events where received_at < now() - interval '30 days'`);
  return { pruned: r.count };
}

/** What still blocks a working connection, in the order to fix it. Names variables, never values. */
export function diagnostics(s: { mode: string; test_recipients: string[]; waba_id: string | null }, health: Pick<WebhookHealth, "last_processed_at" | "rejected_24h">) {
  const items: { ok: boolean; label: string; fix?: string }[] = [
    { ok: hasEnv("WHATSAPP_TOKEN"), label: "Access token on the server", fix: "Set WHATSAPP_TOKEN in hPanel → Node.js → Environment variables" },
    { ok: hasEnv("WHATSAPP_PHONE_NUMBER_ID"), label: "Phone Number ID", fix: "Set WHATSAPP_PHONE_NUMBER_ID (Meta → WhatsApp → API Setup)" },
    { ok: Boolean(wabaIdFrom(s)), label: "WhatsApp Business Account ID (for templates)", fix: "Enter it below or set WHATSAPP_BUSINESS_ACCOUNT_ID" },
    { ok: hasEnv("META_APP_SECRET"), label: "App secret (webhook signature check)", fix: "Set META_APP_SECRET (Meta → App settings → Basic)" },
    { ok: hasEnv("WHATSAPP_VERIFY_TOKEN"), label: "Webhook verify token", fix: "Set WHATSAPP_VERIFY_TOKEN to a long random string and use the same value in Meta" },
    { ok: hasEnv("WHATSAPP_INBOUND_CLIENT_ID"), label: "Client that receives new WhatsApp contacts", fix: "Set WHATSAPP_INBOUND_CLIENT_ID to a client's ID" },
    { ok: s.test_recipients.length > 0, label: "At least one test recipient", fix: "Add your own WhatsApp number below (and in Meta's allowed list)" },
    { ok: Boolean(health.last_processed_at), label: "Webhook has delivered at least one event", fix: "Subscribe the webhook to 'messages' in Meta, then message the test number" },
    { ok: health.rejected_24h === 0, label: "No rejected webhook signatures in 24h", fix: "META_APP_SECRET must be the secret of the same Meta app" },
  ];
  return items;
}

// ---------- AI reply suggestions (human approval required) ----------
const SUGGEST_RULES = `You draft WhatsApp replies for a human agent to review; nothing you write is sent automatically.
Reply in the customer's language (English, Hindi or Hinglish). Under 70 words, warm and specific, one clear next step.
Never invent prices, stock, offers, dates or policies that are not in the context; ask a question or offer a call instead.
If the customer is angry, asks for a refund, reports a legal or safety issue, or wants a human, start your reply with "ESCALATE:" and a one-line reason.`;

/** Drafts one reply from the conversation and stores it as a pending suggestion. Sends nothing. */
export async function suggestReply(agencyId: string, leadId: string, userId: string): Promise<{ ok: true; id: string; escalate: boolean } | { ok: false; error: string }> {
  const ctx = await asSystem(async (tx) => {
    const [l] = await tx<{ client_id: string; name: string; interest: string | null; city: string | null; stage: string | null; client: string; industry: string | null }[]>`
      select l.client_id, l.name, l.interest, l.city, s.label as stage, c.name as client, c.industry from agency.leads l join agency.clients c on c.id = l.client_id
        left join agency.pipeline_stages s on s.id = l.stage_id where l.id = ${leadId} and l.agency_id = ${agencyId}`;
    if (!l) return null;
    const plan = await featureBlock(tx, l.client_id, "ai");
    const [agent] = await tx<{ system_prompt: string; model: string; enabled: boolean }[]>`select system_prompt, model, enabled from agency.ai_agents where agency_id = ${agencyId} and key = 'support'`;
    const msgs = await tx<{ id: string; direction: string; body: string | null; template: string | null }[]>`
      select id, direction, body, template from agency.messages where lead_id = ${leadId} and channel = 'whatsapp' and status <> 'skipped' order by created_at desc limit 12`;
    return { l, plan, agent, msgs: msgs.reverse() };
  });
  if (!ctx) return { ok: false, error: "Lead not found" };
  if (ctx.plan) return { ok: false, error: ctx.plan };
  if (!ctx.agent?.enabled) return { ok: false, error: "The Customer Support Agent is turned off in AI Center → Agents" };
  if (!modelConfigured(ctx.agent.model)) return { ok: false, error: `AI not connected. ${AI_SETUP_HINT}` };
  if (await isProviderDisabled(agencyId, providerOf(ctx.agent.model))) return { ok: false, error: DISABLED_DETAIL[providerOf(ctx.agent.model)] };
  const quota = await aiQuotaBlock(agencyId);
  if (quota) return { ok: false, error: quota };
  const lastIn = [...ctx.msgs].reverse().find((m) => m.direction === "inbound");
  if (!lastIn) return { ok: false, error: "No customer message to reply to yet" };
  const transcript = ctx.msgs.map((m) => `${m.direction === "inbound" ? "Customer" : "Us"}: ${m.body ?? (m.template ? `[template ${m.template}]` : "")}`).join("\n");
  const about = `Business: ${ctx.l.client}${ctx.l.industry ? ` (${ctx.l.industry})` : ""}. Customer: ${ctx.l.name}${ctx.l.city ? `, ${ctx.l.city}` : ""}. Interest: ${ctx.l.interest ?? "unknown"}. Stage: ${ctx.l.stage ?? "new"}.`;
  const res = await chat(`${ctx.agent.system_prompt}\n\n${SUGGEST_RULES}\n\n${about}`, [{ role: "user", content: `Conversation so far:\n${transcript}\n\nDraft our next WhatsApp reply.` }],
    { model: ctx.agent.model, effort: "low", maxTokens: 1200 });
  if (!res.ok) return { ok: false, error: res.error };
  const text = res.text.trim().slice(0, 4096);
  if (!text) return { ok: false, error: "The AI returned an empty reply, try again" };
  const escalate = /^ESCALATE:/i.test(text);
  const id = await asSystem(async (tx) => {
    const [r] = await tx<{ id: string }[]>`insert into agency.ai_reply_suggestions (agency_id, client_id, lead_id, for_message_id, body, model, created_by)
      values (${agencyId}, ${ctx.l.client_id}, ${leadId}, ${lastIn.id}, ${text}, ${res.model ?? ctx.agent!.model}, ${userId}) returning id`;
    return r.id;
  });
  return { ok: true, id, escalate };
}

/** Escalation: a high-priority task and a notification for the Super Admin; the conversation is assigned to them. */
export async function escalateConversation(tx: Tx, agencyId: string, leadId: string, reason: string, byUserId: string) {
  const [l] = await tx<{ client_id: string; name: string }[]>`select client_id, name from agency.leads where id = ${leadId}`;
  if (!l) return;
  const [owner] = await tx<{ id: string }[]>`select id from agency.profiles where agency_id = ${agencyId} and role = 'owner' and active order by created_at limit 1`;
  await insertTask(tx, { agencyId, clientId: l.client_id, leadId, title: `Escalated WhatsApp: ${reason}`.slice(0, 200), dueAt: new Date(Date.now() + 3600e3),
    assigneeId: owner?.id ?? null, priority: "high", createdBy: byUserId });
  if (owner) {
    await tx`insert into agency.notifications (agency_id, user_id, title, body, link) values (${agencyId}, ${owner.id}, ${`Escalated: ${l.name}`.slice(0, 200)}, ${reason.slice(0, 500)}, ${`/conversations/${leadId}`})`;
    await tx`insert into agency.conversation_state (lead_id, agency_id, client_id, assigned_to, status) values (${leadId}, ${agencyId}, ${l.client_id}, ${owner.id}, 'open')
             on conflict (lead_id) do update set assigned_to = excluded.assigned_to, status = 'open'`;
  }
  await addActivity(tx, { agencyId, clientId: l.client_id, leadId, type: "note", body: `Conversation escalated: ${reason}`, actorType: "user", userId: byUserId });
}

/** Can this lead be sent free text right now? (for the composer: shows why not before the person types) */
export async function composerBlock(tx: Tx, agencyId: string, lead: Parameters<typeof whatsappPolicy>[0], kind: "text" | "template") {
  return whatsappPolicy(lead, kind) ?? modeBlock(await loadWaSettings(tx, agencyId), toE164(lead.phone), "user");
}
