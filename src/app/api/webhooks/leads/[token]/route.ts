
import { asSystem } from "@/db/sql";
import { addActivity, findExistingLead, insertLead, type CustomField } from "@/db/crm";
import { leadSchema } from "@/services/schemas";
import { normaliseSource, toNumber } from "@/services/csv";
import { runAutomations } from "@/services/automationEngine";
import { rateLimit } from "@/lib/rateLimit";

/**
 * Public inbound lead endpoint. The unguessable per-client token in the URL is the credential.
 * Accepts JSON or form-encoded bodies (HTML forms, Zapier, Make, Meta lead relays).
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token)) return Response.json({ error: "Not found" }, { status: 404 });
  const rl = rateLimit(`wh:${token}`, 60, 60_000);
  if (!rl.ok) return Response.json({ error: "Too many requests" }, { status: 429, headers: { "retry-after": String(rl.retryAfterSec) } });
  if (Number(req.headers.get("content-length") ?? 0) > 50_000) return Response.json({ error: "Body too large" }, { status: 413 });

  let body: Record<string, unknown>;
  try {
    const ct = req.headers.get("content-type") ?? "";
    body = ct.includes("application/json") ? await req.json() : Object.fromEntries((await req.formData()).entries());
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch { return Response.json({ error: "Send a JSON object or form fields" }, { status: 400 }); }

  const client = await asSystem(async (tx) => (await tx<{ id: string; agency_id: string; status: string; custom_fields: CustomField[] }[]>`
    select id, agency_id, status, custom_fields from agency.clients where lead_webhook_token = ${token}`)[0]);
  if (!client || client.status === "archived") return Response.json({ error: "Not found" }, { status: 404 });

  const s = (k: string) => (body[k] == null ? "" : String(body[k]).slice(0, 500));
  const p = leadSchema.safeParse({
    clientId: client.id, name: s("name") || s("full_name") || `${s("first_name")} ${s("last_name")}`.trim(),
    phone: s("phone") || s("phone_number") || s("mobile"), email: s("email"), city: s("city"),
    source: normaliseSource(s("source") || "website"), interest: s("interest") || s("product") || s("model"),
    budget: s("budget") ? String(toNumber(s("budget"))) : "",
  });
  if (!p.success) return Response.json({ error: p.error.issues[0].message, field: p.error.issues[0].path.join(".") }, { status: 422 });
  const custom: Record<string, string> = {};
  const lower = Object.fromEntries(Object.entries(body).map(([k, v]) => [k.toLowerCase().trim(), v]));
  for (const f of client.custom_fields) {
    const v = body[f.key] ?? lower[f.label.toLowerCase()]; // match by field key or by its label
    if (v != null && String(v).trim()) custom[f.key] = String(v).slice(0, 300);
  }

  const dup = await asSystem(async (tx) => {
    const d = await findExistingLead(tx, client.id, p.data.phone, p.data.email);
    if (d) await addActivity(tx, { agencyId: client.agency_id, clientId: client.id, leadId: d.id, type: "system", actorType: "system",
      body: `Repeat enquiry via webhook (source: ${p.data.source}${p.data.interest ? `, interest: ${p.data.interest}` : ""})` });
    return d;
  });
  if (dup) return Response.json({ ok: true, id: dup.id, duplicate: true }, { status: 200 }); // no new lead, no automations re-fired
  const id = await asSystem(async (tx) => {
    const id = await insertLead(tx, client.agency_id, { ...p.data, ownerId: null, stageKey: null, custom });
    // Consent captured by the form itself (e.g. an unticked-by-default checkbox). Stored with its source for audit.
    const yes = (k: string) => ["true", "1", "yes", "on"].includes(s(k).toLowerCase());
    if (yes("whatsapp_consent") || yes("call_consent"))
      await tx`update agency.leads set whatsapp_opt_in = ${yes("whatsapp_consent")}, call_consent = ${yes("call_consent")},
               whatsapp_opt_in_source = ${yes("whatsapp_consent") ? `Lead form consent checkbox (${s("form_name") || "webhook"}, ${new Date().toISOString().slice(0, 10)})` : null}
               where id = ${id}`;
    await addActivity(tx, { agencyId: client.agency_id, clientId: client.id, leadId: id, type: "system", body: `Lead received via webhook${s("utm_campaign") ? ` (campaign: ${s("utm_campaign")})` : ""}`, actorType: "system" });
    return id;
  });
  await runAutomations({ agencyId: client.agency_id, trigger: "lead.created", leadId: id });
  return Response.json({ ok: true, id }, { status: 201 });
}

export const GET = () => Response.json({ error: "Use POST" }, { status: 405 });

