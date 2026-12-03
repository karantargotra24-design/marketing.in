import "server-only";
import { asSystem } from "@/db/sql";
import { addActivity, findExistingLead, insertLead, type CustomField } from "@/db/crm";
import { leadSchema } from "./schemas";
import { runAutomations } from "./automationEngine";
import { isProviderDisabled } from "@/integrations/state";
import { log } from "@/lib/log";

/**
 * Meta Lead Ads (instant forms): Page "leadgen" webhook → fetch the lead from the Graph API → CRM lead in the client mapped to
 * that Facebook Page. Idempotent per leadgen id (agency.meta_lead_events). Docs: developers.facebook.com/docs/marketing-api/guides/lead-ads
 */
const GRAPH = () => process.env.META_GRAPH_BASE || "https://graph.facebook.com/v26.0";
type Fetch = typeof fetch;

export type LeadgenChange = { leadgenId: string; pageId: string; formId: string | null; adId: string | null };

/** Extracts leadgen changes from a Page webhook payload. Anything else is ignored. */
export function parseLeadgenChanges(payload: unknown): LeadgenChange[] {
  const p = payload as { object?: string; entry?: { id?: string; changes?: { field?: string; value?: Record<string, unknown> }[] }[] };
  if (p?.object !== "page" || !Array.isArray(p.entry)) return [];
  const out: LeadgenChange[] = [];
  for (const e of p.entry) for (const c of e.changes ?? []) {
    if (c.field !== "leadgen" || !c.value) continue;
    const id = String(c.value.leadgen_id ?? ""), page = String(c.value.page_id ?? e.id ?? "");
    if (/^[0-9]{5,40}$/.test(id) && /^[0-9]{5,25}$/.test(page))
      out.push({ leadgenId: id, pageId: page, formId: c.value.form_id ? String(c.value.form_id) : null, adId: c.value.ad_id ? String(c.value.ad_id) : null });
  }
  return out;
}

type FieldData = { name?: string; values?: string[] }[];
/** Maps Meta's standard and custom form questions onto a lead. Unknown questions are kept as answers for the activity note. */
export function mapFieldData(fields: FieldData, custom: CustomField[] = []) {
  const v: Record<string, string> = {};
  for (const f of fields ?? []) if (f.name) v[f.name.toLowerCase()] = (f.values ?? []).join(", ").slice(0, 500);
  const take = (...keys: string[]) => { for (const k of keys) if (v[k]) { const x = v[k]; return x; } return ""; };
  const used = new Set(["full_name", "first_name", "last_name", "phone_number", "phone", "email", "city"]);
  const name = take("full_name") || `${take("first_name")} ${take("last_name")}`.trim();
  const customOut: Record<string, string> = {};
  for (const cf of custom) {
    const key = [cf.key.toLowerCase(), cf.label.toLowerCase()].find((k) => v[k]);
    if (key) { customOut[cf.key] = v[key].slice(0, 300); used.add(key); }
  }
  const answers = Object.entries(v).filter(([k]) => !used.has(k)).map(([k, val]) => `${k.replace(/_/g, " ")}: ${val}`);
  return { name, phone: take("phone_number", "phone"), email: take("email"), city: take("city"), custom: customOut, answers };
}

export async function fetchLead(leadgenId: string, f: Fetch = fetch) {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  if (!token) throw new Error("META_ACCESS_TOKEN is not set");
  const res = await f(`${GRAPH()}/${leadgenId}?fields=created_time,field_data,ad_name,campaign_name,form_id,platform`,
    { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  const json = (await res.json().catch(() => ({}))) as { field_data?: FieldData; ad_name?: string; campaign_name?: string; form_id?: string; platform?: string; error?: { code?: number; message?: string } };
  if (!res.ok) throw new Error(`Meta ${res.status}${json.error?.code ? ` (code ${json.error.code})` : ""}: ${(json.error?.message ?? "lead could not be read").slice(0, 200)}`);
  return json;
}

export type ProcessResult = { leadgenId: string; status: "created" | "duplicate" | "unmapped" | "failed" | "skipped"; leadId?: string; retryable?: boolean };

export async function processLeadgen(c: LeadgenChange, f: Fetch = fetch): Promise<ProcessResult> {
  // Claim the event: new, or a previous attempt that failed. A processed/duplicate/unmapped event is never processed twice.
  const claimed = await asSystem(async (tx) => (await tx`
    insert into agency.meta_lead_events (leadgen_id, page_id, form_id, status) values (${c.leadgenId}, ${c.pageId}, ${c.formId}, 'received')
    on conflict (leadgen_id) do update set received_at = now(), status = 'received', error = null
      where agency.meta_lead_events.status = 'failed' returning leadgen_id`).length > 0);
  if (!claimed) return { leadgenId: c.leadgenId, status: "skipped" };
  const done = (status: "created" | "duplicate" | "unmapped" | "failed", x: { agencyId?: string; clientId?: string; leadId?: string; error?: string } = {}) =>
    asSystem((tx) => tx`update agency.meta_lead_events set status = ${status}, agency_id = ${x.agencyId ?? null}, client_id = ${x.clientId ?? null},
      lead_id = ${x.leadId ?? null}, error = ${x.error?.slice(0, 500) ?? null}, processed_at = now() where leadgen_id = ${c.leadgenId}`);

  const [client] = await asSystem((tx) => tx<{ id: string; agency_id: string; status: string; custom_fields: CustomField[] }[]>`
    select id, agency_id, status, custom_fields from agency.clients where meta_page_id = ${c.pageId}`);
  if (!client || client.status === "archived") { await done("unmapped"); return { leadgenId: c.leadgenId, status: "unmapped" }; }
  const ids = { agencyId: client.agency_id, clientId: client.id };
  if (await isProviderDisabled(client.agency_id, "meta_leads")) { await done("failed", { ...ids, error: "Meta Lead Ads is switched off in Integrations" }); return { leadgenId: c.leadgenId, status: "failed" }; }

  let lead: Awaited<ReturnType<typeof fetchLead>>;
  try { lead = await fetchLead(c.leadgenId, f); }
  catch (e) {
    const msg = e instanceof Error ? e.message : "lead could not be read";
    await done("failed", { ...ids, error: msg });
    log.warn("meta.leads", { leadgenId: c.leadgenId, error: msg.slice(0, 120) });
    return { leadgenId: c.leadgenId, status: "failed", retryable: !/\b4\d\d\b/.test(msg) || /\b429\b/.test(msg) };
  }
  const m = mapFieldData(lead.field_data ?? [], client.custom_fields);
  const p = leadSchema.safeParse({ clientId: client.id, name: m.name || "Meta lead", phone: m.phone, email: m.email, city: m.city, source: "meta_ads", interest: lead.campaign_name ?? "", budget: "" });
  if (!p.success) { await done("failed", { ...ids, error: `Lead data rejected: ${p.error.issues[0].message}` }); return { leadgenId: c.leadgenId, status: "failed" }; }
  const via = `Meta Lead Ads${lead.platform ? ` (${lead.platform})` : ""}${lead.ad_name ? `, ad “${lead.ad_name}”` : ""}${lead.campaign_name ? `, campaign “${lead.campaign_name}”` : ""}`;
  const answers = m.answers.length ? `\nForm answers:\n${m.answers.join("\n")}` : "";

  const existing = await asSystem(async (tx) => {
    const d = await findExistingLead(tx, client.id, p.data.phone, p.data.email);
    if (d) await addActivity(tx, { ...ids, leadId: d.id, type: "system", actorType: "system", body: `Repeat enquiry via ${via}${answers}` });
    return d;
  });
  if (existing) { await done("duplicate", { ...ids, leadId: existing.id }); return { leadgenId: c.leadgenId, status: "duplicate", leadId: existing.id }; }
  const id = await asSystem(async (tx) => {
    const id = await insertLead(tx, client.agency_id, { ...p.data, ownerId: null, stageKey: null, custom: m.custom });
    await addActivity(tx, { ...ids, leadId: id, type: "system", actorType: "system", body: `Lead received via ${via}${answers}` });
    return id;
  });
  await done("created", { ...ids, leadId: id });
  await runAutomations({ agencyId: client.agency_id, trigger: "lead.created", leadId: id });
  return { leadgenId: c.leadgenId, status: "created", leadId: id };
}

/** Subscribes a Facebook Page to this app's leadgen webhook (configuration only; no ads or leads are changed). */
export async function subscribePageToLeads(pageId: string, f: Fetch = fetch): Promise<{ ok: boolean; detail: string }> {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  if (!token) return { ok: false, detail: "META_ACCESS_TOKEN is not set" };
  const pg = await f(`${GRAPH()}/${pageId}?fields=access_token,name`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  const pj = (await pg.json().catch(() => ({}))) as { access_token?: string; name?: string; error?: { message?: string } };
  if (!pg.ok || !pj.access_token) return { ok: false, detail: `Page not accessible with this token: ${(pj.error?.message ?? `HTTP ${pg.status}`).slice(0, 200)}. Assign the Page to the system user with the Leads task.` };
  const sub = await f(`${GRAPH()}/${pageId}/subscribed_apps`, { method: "POST", signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ subscribed_fields: "leadgen", access_token: pj.access_token }).toString() });
  const sj = (await sub.json().catch(() => ({}))) as { success?: boolean; error?: { message?: string } };
  return sub.ok && sj.success ? { ok: true, detail: `Page “${pj.name ?? pageId}” now sends new leads to Growth OS` } : { ok: false, detail: `Subscription failed: ${(sj.error?.message ?? `HTTP ${sub.status}`).slice(0, 200)}` };
}
