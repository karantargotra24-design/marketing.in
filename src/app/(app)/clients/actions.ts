"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asSystem, asUser } from "@/db/sql";
import { insertClient, setCustomFields, updateClient, type CustomField } from "@/db/crm";
import { audit } from "@/db/audit";
import { requireOwner, requireStaff } from "@/services/auth";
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
  const u = await requireOwner();
  const id = z.string().uuid().parse(fd.get("id"));
  await asSystem((tx) => tx`update agency.clients set lead_webhook_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
                            where id = ${id} and agency_id = ${u.agencyId}`);
  await asUser(u.userId, (tx) => audit(tx, u, "client.webhook_rotate", "client", id));
  revalidatePath(`/clients/${id}`);
}

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email"), fullName: z.string().trim().min(1, "Name is required").max(120),
  password: z.string().min(10, "Temporary password: at least 10 characters").max(200),
});
export async function addClientLoginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const clientId = z.string().uuid().parse(fd.get("id"));
  const p = loginSchema.safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  try { await createLogin(u, { ...p.data, role: "client", clientId }); } catch (e) { return fail(e instanceof Error ? e.message : "Could not create login"); }
  revalidatePath(`/clients/${clientId}`);
  return ok("Client login created. Share the email and temporary password securely.");
}
