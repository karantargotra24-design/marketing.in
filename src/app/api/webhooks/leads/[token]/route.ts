
import { asSystem } from "@/db/sql";
import { type CustomField } from "@/db/crm";
import { normaliseSource, toNumber } from "@/services/csv";
import { captureInboundLead, matchCustomFields } from "@/services/leadCapture";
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
  const yes = (k: string) => ["true", "1", "yes", "on"].includes(s(k).toLowerCase());
  const r = await captureInboundLead(client, {
    name: s("name") || s("full_name") || `${s("first_name")} ${s("last_name")}`.trim(),
    phone: s("phone") || s("phone_number") || s("mobile"), email: s("email"), city: s("city"),
    source: normaliseSource(s("source") || "website"), interest: s("interest") || s("product") || s("model"),
    budget: s("budget") ? String(toNumber(s("budget"))) : "",
    custom: matchCustomFields(client.custom_fields, body),
    // Consent captured by the form itself (e.g. an unticked-by-default checkbox). Stored with its source for audit.
    whatsappConsent: yes("whatsapp_consent"), callConsent: yes("call_consent"), consentSource: `Lead form consent checkbox (${s("form_name") || "webhook"})`,
    activity: `Lead received via webhook${s("utm_campaign") ? ` (campaign: ${s("utm_campaign")})` : ""}`,
    repeatActivity: `Repeat enquiry via webhook (source: ${normaliseSource(s("source") || "website")}${s("interest") ? `, interest: ${s("interest")}` : ""})`,
  });
  if (!r.ok) return Response.json({ error: r.error, field: r.field }, { status: 422 });
  if (r.duplicate) return Response.json({ ok: true, id: r.id, duplicate: true }, { status: 200 }); // no new lead, no automations re-fired
  return Response.json({ ok: true, id: r.id }, { status: 201 });
}

export const GET = () => Response.json({ error: "Use POST" }, { status: 405 });

