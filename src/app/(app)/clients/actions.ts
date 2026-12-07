"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asSystem, asUser } from "@/db/sql";
import { insertClient, setCustomFields, updateClient, type CustomField } from "@/db/crm";
import { audit } from "@/db/audit";
import { requireAdmin, requireStaff } from "@/services/auth";
import { clientSchema, clientUpdateSchema, fd2obj } from "@/services/schemas";
import { templateForIndustry } from "@/services/pipelines";
import { createLogin } from "@/services/team";
import { fail, ok, type ActionState } from "@/lib/actionState";

export async function createClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = clientSchema.safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const tpl = p.data.pipeline_template === "auto" ? templateForIndustry(p.data.industry) : p.data.pipeline_template;
  let id: string;
  try {
    id = await asUser(u.userId, async (tx) => {
      const id = await insertClient(tx, u.agencyId, { ...p.data, pipeline_template: tpl });
      await audit(tx, u, "client.create", "client", id, { name: p.data.name, pipeline: tpl });
      return id;
    });
  } catch (e) { return fail(e instanceof Error ? e.message : "Could not add client"); }
  revalidatePath("/clients");
  redirect(`/clients/${id}`);
}

export async function updateClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const p = clientUpdateSchema.safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  await asUser(u.userId, async (tx) => { await updateClient(tx, id, p.data); await audit(tx, u, "client.update", "client", id, { status: p.data.status }); });
  revalidatePath(`/clients/${id}`);
  return ok("Saved");
}

const fieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,30}$/, "Field key: lowercase letters, numbers, underscores"),
  label: z.string().trim().min(1).max(60), type: z.enum(["text", "number", "select", "date"]),
  options: z.string().max(500).optional(),
});
export async function addCustomFieldAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const label = String(fd.get("label") ?? "");
  const p = fieldSchema.safeParse({ ...fd2obj(fd), key: label.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "f_$1") });
  if (!p.success) return fail(p.error.issues[0].message);
  await asUser(u.userId, async (tx) => {
    const [c] = await tx<{ custom_fields: CustomField[] }[]>`select custom_fields from agency.clients where id = ${id}`;
    const fields = (c?.custom_fields ?? []).filter((f) => f.key !== p.data.key);
    if (fields.length >= 20) throw new Error("Up to 20 custom fields");
    fields.push({ key: p.data.key, label: p.data.label, type: p.data.type, options: p.data.type === "select" ? (p.data.options ?? "").split(",").map((s) => s.trim()).filter(Boolean) : undefined });
    await setCustomFields(tx, id, fields);
  });
  revalidatePath(`/clients/${id}`);
  return ok("Field added");
}
export async function removeCustomFieldAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const key = String(fd.get("key"));
  await asUser(u.userId, async (tx) => {
    const [c] = await tx<{ custom_fields: CustomField[] }[]>`select custom_fields from agency.clients where id = ${id}`;
    await setCustomFields(tx, id, (c?.custom_fields ?? []).filter((f) => f.key !== key));
  });
  revalidatePath(`/clients/${id}`);
}

export async function rotateWebhookAction(fd: FormData) {
  const u = await requireAdmin();
  const id = z.string().uuid().parse(fd.get("id"));
  await asSystem((tx) => tx`update agency.clients set lead_webhook_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
                            where id = ${id} and agency_id = ${u.agencyId}`);
  await asUser(u.userId, (tx) => audit(tx, u, "client.webhook_rotate", "client", id));
  revalidatePath(`/clients/${id}`);
}

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email"), fullName: z.string().trim().min(1, "Name is required").max(120),
  password: z.string().min(12, "Temporary password: at least 12 characters").max(200),
  clientRole: z.enum(["admin", "member"]).default("admin"),
});
export async function addClientLoginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireAdmin();
  const clientId = z.string().uuid().parse(fd.get("id"));
  const p = loginSchema.safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  try { await createLogin(u, { ...p.data, role: "client", clientId }); } catch (e) { return fail(e instanceof Error ? e.message : "Could not create login"); }
  revalidatePath(`/clients/${clientId}`);
  return ok("Client login created. Share the temporary password privately: they set their own at first sign-in.");
}

const adsSchema = z.object({
  meta_ad_account_id: z.string().trim().transform((v) => (v ? (v.startsWith("act_") ? v : `act_${v}`) : null)).refine((v) => !v || /^act_[0-9]{5,20}$/.test(v), "Meta ad account: act_ followed by digits"),
  google_ads_customer_id: z.string().trim().transform((v) => v.replace(/-/g, "") || null).refine((v) => !v || /^[0-9]{10}$/.test(v), "Google Ads customer ID: 10 digits (123-456-7890)"),
  meta_page_id: z.string().trim().transform((v) => v || null).refine((v) => !v || /^[0-9]{5,25}$/.test(v), "Facebook Page ID: digits only (Page → About → Page transparency)"),
  ga4_property_id: z.string().trim().transform((v) => v.replace(/^properties\//, "") || null).refine((v) => !v || /^[0-9]{6,12}$/.test(v), "GA4 property ID: 6–12 digits (GA4 → Admin → Property details)"),
  portal_requires_subscription: z.string().optional().transform((v) => v === "on"),
});
export async function saveAdAccountsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const p = adsSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  try {
    await asUser(u.userId, async (tx) => { await tx`update agency.clients set ${tx(p.data)} where id = ${id}`; await audit(tx, u, "client.integrations", "client", id, p.data); });
  } catch (e) {
    if (e instanceof Error && /clients_meta_page_unique/.test(e.message)) return fail("That Facebook Page is already linked to another client");
    throw e;
  }
  revalidatePath(`/clients/${id}`);
  return ok("Saved");
}
export async function syncAdsNowAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const { rateLimit } = await import("@/lib/rateLimit");
  if (!rateLimit(`sync:${id}`, 3, 10 * 60_000).ok) return fail("Synced recently, try again in a few minutes");
  const owned = await asUser(u.userId, async (tx) => (await tx`select 1 from agency.clients where id = ${id}`).length > 0);
  if (!owned) return fail("Client not found");
  const { syncClientAds } = await import("@/services/adsSync");
  const r = await syncClientAds(id, 30);
  revalidatePath(`/clients/${id}`); revalidatePath("/marketing");
  if (!r.length) return fail("Add a Meta ad account or Google Ads customer ID first");
  const msg = r.map((x) => `${x.provider}: ${x.status}${x.rows ? ` (${x.rows} rows)` : ""}${x.error ? ` – ${x.error}` : ""}`).join(" · ");
  return r.every((x) => x.status === "success") ? ok(msg) : fail(msg);
}

/** Connects the client's Facebook Page to the Meta Lead Ads webhook (Meta configuration only; no ads or leads change). */
export async function subscribeMetaPageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireAdmin();
  const id = z.string().uuid().parse(fd.get("id"));
  const { rateLimit } = await import("@/lib/rateLimit");
  if (!rateLimit(`metasub:${id}`, 5, 10 * 60_000).ok) return fail("Tried recently, wait a few minutes");
  const page = await asUser(u.userId, async (tx) => (await tx<{ meta_page_id: string | null }[]>`select meta_page_id from agency.clients where id = ${id}`)[0]?.meta_page_id);
  if (!page) return fail("Save the Facebook Page ID first");
  const { subscribePageToLeads } = await import("@/services/metaLeads");
  const r = await subscribePageToLeads(page);
  await asUser(u.userId, (tx) => audit(tx, u, "client.meta_page_subscribe", "client", id, { page, ok: r.ok }));
  return r.ok ? ok(r.detail) : fail(r.detail);
}
