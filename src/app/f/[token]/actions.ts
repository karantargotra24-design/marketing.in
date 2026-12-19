"use server";
import { asSystem } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import type { CustomField } from "@/db/crm";
import { clientIp } from "@/services/auth";
import { captureInboundLead, matchCustomFields } from "@/services/leadCapture";
import { checkFormStamp } from "@/lib/formGuard";
import { STANDARD_KEYS, validateSubmission, type FormField } from "@/lib/leadForms";
import { rateLimit } from "@/lib/rateLimit";
import { fail, ok, type ActionState } from "@/lib/actionState";
import { log } from "@/lib/log";

/**
 * Public submission of a hosted lead form. Anti-abuse: honeypot, signed render time, per-IP+form rate limit, strict field
 * validation (only the form's own fields are read). Never reveals whether the person is already a lead.
 */
export async function submitLeadFormAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const token = String(fd.get("token") ?? "");
  if (!/^[a-f0-9]{32}$/.test(token)) return fail("This form is not available");
  const ip = await clientIp();
  if (!rateLimit(`form:${token}:${ip}`, 8, 10 * 60_000).ok) return fail("Too many submissions from your connection. Please try again in a few minutes.");
  if (String(fd.get("company_website") ?? "").trim()) return ok("Thank you!"); // honeypot: silently accept, store nothing
  const stamp = checkFormStamp(token, String(fd.get("t") ?? ""));
  if (stamp === "too_fast") return fail("Please take a moment to check your details, then submit again.");
  if (stamp !== "ok") return fail("This page has expired. Please reload it and submit again.");

  const form = await asSystem(async (tx) => (await tx<{ id: string; name: string; fields: FormField[]; thank_you: string | null; source: string; ask_whatsapp_consent: boolean;
    ask_call_consent: boolean; client_id: string; agency_id: string; client_status: string; custom_fields: CustomField[] }[]>`
    select f.id, f.name, f.fields, f.thank_you, f.source, f.ask_whatsapp_consent, f.ask_call_consent, c.id as client_id, c.agency_id, c.status as client_status, c.custom_fields
      from agency.lead_forms f join agency.clients c on c.id = f.client_id where f.token = ${token} and f.active`)[0]);
  if (!form || form.client_status === "archived") return fail("This form is not available");
  if (await asSystem((tx) => featureBlock(tx, form.client_id, "lead_forms"))) return fail("This form is not available");

  const v = validateSubmission(form.fields, Object.fromEntries(fd.entries()));
  if (!v.ok) return fail(v.error);
  const val = v.values;
  const custom = matchCustomFields(form.custom_fields, val);
  const labels = new Map(form.fields.map((f) => [f.key, f.label]));
  const answers = Object.entries(val).filter(([k]) => !(STANDARD_KEYS as readonly string[]).includes(k) && !Object.keys(custom).includes(k)).map(([k, x]) => `${labels.get(k) ?? k}: ${x}`);
  const note = answers.length ? `\nForm answers:\n${answers.join("\n")}` : "";
  const r = await captureInboundLead({ id: form.client_id, agency_id: form.agency_id, custom_fields: form.custom_fields }, {
    name: val.name ?? "", phone: val.phone ?? "", email: val.email ?? "", city: val.city ?? "", source: form.source, interest: val.interest ?? "",
    budget: val.budget ? val.budget.replace(/,/g, "") : "", custom,
    whatsappConsent: form.ask_whatsapp_consent && fd.get("whatsapp_consent") === "on", callConsent: form.ask_call_consent && fd.get("call_consent") === "on",
    consentSource: `Consent checkbox on lead form “${form.name}”`,
    activity: `Lead received via form “${form.name}”${note}`, repeatActivity: `Repeat enquiry via form “${form.name}”${note}`,
  });
  if (!r.ok) return fail(r.error);
  await asSystem((tx) => tx`update agency.lead_forms set submissions = submissions + 1 where id = ${form.id}`).catch((e) => log.warn("form.count", { e: String(e).slice(0, 80) }));
  return ok(form.thank_you || "Thank you! We'll be in touch shortly.");
}
