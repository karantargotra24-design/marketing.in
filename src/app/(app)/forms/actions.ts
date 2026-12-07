"use server";
import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asSystem, asUser } from "@/db/sql";
import { featureBlock, limitBlock } from "@/services/entitlements";
import { audit } from "@/db/audit";
import { requireAdmin, requireStaff } from "@/services/auth";
import { parseFields } from "@/lib/leadForms";
import { fail, ok, type ActionState } from "@/lib/actionState";

const SOURCES = ["meta_ads", "google_ads", "website", "whatsapp", "walk_in", "referral", "marketplace", "phone_call", "instagram", "other"] as const;
const schema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  clientId: z.string().uuid("Choose a client"),
  name: z.string().trim().min(1, "Name the form").max(120),
  headline: z.string().trim().max(160).optional(),
  intro: z.string().trim().max(1500).optional(),
  buttonLabel: z.string().trim().min(1).max(40).default("Submit"),
  thankYou: z.string().trim().max(500).optional(),
  source: z.enum(SOURCES).default("website"),
  askWhatsappConsent: z.string().optional(),
  askCallConsent: z.string().optional(),
  fields: z.string().max(20_000),
});

/** Create or update a hosted lead form. The public URL token is random (128-bit) and never changes on edit. */
export async function saveLeadFormAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = schema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  let raw: unknown; try { raw = JSON.parse(p.data.fields); } catch { return fail("Fields could not be read"); }
  const f = parseFields(raw);
  if (!f.ok) return fail(f.error);
  const d = p.data;
  const row = { client_id: d.clientId, name: d.name, headline: d.headline || null, intro: d.intro || null, button_label: d.buttonLabel, thank_you: d.thankYou || null,
    source: d.source, ask_whatsapp_consent: d.askWhatsappConsent === "on", ask_call_consent: d.askCallConsent === "on" };
  const r = await asUser(u.userId, async (tx) => {
    const [c] = await tx`select 1 from agency.clients where id = ${d.clientId}`;
    if (!c) return { error: "Client not found" };
    const blocked = await asSystem(async (sx) => (await featureBlock(sx, d.clientId, "lead_forms")) ?? (d.id ? null : await limitBlock(sx, d.clientId, "lead_forms")));
    if (blocked) return { error: blocked };
    if (d.id) {
      const [x] = await tx<{ id: string }[]>`update agency.lead_forms set ${tx(row)}, fields = ${tx.json(f.fields as never)} where id = ${d.id} returning id`;
      if (!x) return { error: "Form not found" };
      await audit(tx, u, "form.update", "lead_form", d.id, { fields: f.fields.length });
      return { id: d.id };
    }
    const [x] = await tx<{ id: string }[]>`insert into agency.lead_forms ${tx({ ...row, agency_id: u.agencyId, token: crypto.randomBytes(16).toString("hex") })}
      returning id`;
    await tx`update agency.lead_forms set fields = ${tx.json(f.fields as never)} where id = ${x.id}`;
    await audit(tx, u, "form.create", "lead_form", x.id, { fields: f.fields.length });
    return { id: x.id };
  });
  if ("error" in r) return fail(r.error!);
  revalidatePath("/forms");
  return ok(d.id ? "Form saved" : "Form created. Share its link or embed it on the client's website.");
}

export async function setLeadFormActiveAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const active = fd.get("active") === "1";
  await asUser(u.userId, async (tx) => {
    await tx`update agency.lead_forms set active = ${active} where id = ${id}`;
    await audit(tx, u, active ? "form.enable" : "form.disable", "lead_form", id, {});
  });
  revalidatePath("/forms");
}

export async function deleteLeadFormAction(fd: FormData) {
  const u = await requireAdmin();
  const id = z.string().uuid().parse(fd.get("id"));
  await asUser(u.userId, async (tx) => {
    const [x] = await tx`delete from agency.lead_forms where id = ${id} returning id`;
    if (x) await audit(tx, u, "form.delete", "lead_form", id, {});
  });
  revalidatePath("/forms");
}
