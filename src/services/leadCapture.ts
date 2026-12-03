import "server-only";
import { asSystem } from "@/db/sql";
import { addActivity, findExistingLead, insertLead, type CustomField } from "@/db/crm";
import { leadSchema } from "./schemas";
import { runAutomations } from "./automationEngine";

export type CaptureClient = { id: string; agency_id: string; custom_fields: CustomField[] };
export type CaptureInput = {
  name: string; phone: string; email: string; city: string; source: string; interest: string; budget: string;
  custom: Record<string, string>; whatsappConsent?: boolean; callConsent?: boolean; consentSource?: string;
  /** Timeline text for a new lead, and for a repeat enquiry from an existing lead. */
  activity: string; repeatActivity: string;
};
export type CaptureResult = { ok: true; id: string; duplicate: boolean } | { ok: false; error: string; field?: string };

/**
 * One inbound lead path for public sources (per-client webhook, hosted forms): validate, de-duplicate by phone/email,
 * create with scoring/assignment, record consent with its source, log on the timeline, then run "lead.created" automations.
 * A repeat enquiry adds a timeline entry instead of a duplicate lead and does not re-fire automations.
 */
export async function captureInboundLead(client: CaptureClient, input: CaptureInput): Promise<CaptureResult> {
  const p = leadSchema.safeParse({ clientId: client.id, name: input.name, phone: input.phone, email: input.email, city: input.city,
    source: input.source, interest: input.interest, budget: input.budget });
  if (!p.success) return { ok: false, error: p.error.issues[0].message, field: p.error.issues[0].path.join(".") };

  const dup = await asSystem(async (tx) => {
    const d = await findExistingLead(tx, client.id, p.data.phone, p.data.email);
    if (d) await addActivity(tx, { agencyId: client.agency_id, clientId: client.id, leadId: d.id, type: "system", actorType: "system", body: input.repeatActivity });
    return d;
  });
  if (dup) return { ok: true, id: dup.id, duplicate: true };

  const id = await asSystem(async (tx) => {
    const id = await insertLead(tx, client.agency_id, { ...p.data, ownerId: null, stageKey: null, custom: input.custom });
    if (input.whatsappConsent || input.callConsent)
      await tx`update agency.leads set whatsapp_opt_in = ${Boolean(input.whatsappConsent)}, call_consent = ${Boolean(input.callConsent)},
               whatsapp_opt_in_source = ${input.whatsappConsent ? `${input.consentSource ?? "Lead form consent checkbox"} (${new Date().toISOString().slice(0, 10)})` : null}
               where id = ${id}`;
    await addActivity(tx, { agencyId: client.agency_id, clientId: client.id, leadId: id, type: "system", body: input.activity, actorType: "system" });
    return id;
  });
  await runAutomations({ agencyId: client.agency_id, trigger: "lead.created", leadId: id });
  return { ok: true, id, duplicate: false };
}

/** Matches submitted values to the client's custom fields by key or by label (case-insensitive). */
export function matchCustomFields(fields: CustomField[], values: Record<string, unknown>): Record<string, string> {
  const lower = Object.fromEntries(Object.entries(values).map(([k, v]) => [k.toLowerCase().trim(), v]));
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = values[f.key] ?? lower[f.label.toLowerCase()];
    if (v != null && String(v).trim()) out[f.key] = String(v).slice(0, 300);
  }
  return out;
}
