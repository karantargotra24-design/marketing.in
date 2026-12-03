"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asSystem, asUser } from "@/db/sql";
import { featureBlock, limitBlock } from "@/services/entitlements";
import { audit } from "@/db/audit";
import { requireStaff } from "@/services/auth";
import { automationSchema, matches, type Condition, type Facts } from "@/services/automationRules";
import { TEMPLATES } from "@/services/automationTemplates";
import { fail, ok, type ActionState } from "@/lib/actionState";

export async function saveAutomationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  let raw: unknown;
  try { raw = JSON.parse(String(fd.get("payload") ?? "")); } catch { return fail("Invalid form data"); }
  const id = z.string().uuid().or(z.literal("")).parse(fd.get("id") ?? "");
  const p = automationSchema.safeParse(raw);
  if (!p.success) { const i = p.error.issues[0]; return fail(`${i.path.join(" → ") || "Form"}: ${i.message}`); }
  const v = p.data;
  if (v.clientId) {
    const blocked = await asSystem(async (sx) => {
      const prev = id ? (await sx<{ client_id: string | null }[]>`select client_id from agency.automations where id = ${id}`)[0]?.client_id : undefined;
      return (await featureBlock(sx, v.clientId, "automations")) ?? (id && prev === v.clientId ? null : await limitBlock(sx, v.clientId!, "automations"));
    });
    if (blocked) return fail(blocked);
  }
  const newId = await asUser(u.userId, async (tx) => {
    const row = { name: v.name, description: v.description || null, client_id: v.clientId, trigger: v.trigger, conditions: tx.json(v.conditions as never), actions: tx.json(v.actions as never), enabled: v.enabled };
    if (id) { await tx`update agency.automations set ${tx(row)} where id = ${id}`; await audit(tx, u, "automation.update", "automation", id, { enabled: v.enabled }); return id; }
    const [r] = await tx<{ id: string }[]>`insert into agency.automations ${tx({ ...row, agency_id: u.agencyId, created_by: u.userId })} returning id`;
    await audit(tx, u, "automation.create", "automation", r.id, { trigger: v.trigger });
    return r.id;
  });
  revalidatePath("/automations");
  if (!id) redirect(`/automations/${newId}?saved=1`);
  return ok("Automation saved");
}

export async function createFromTemplateAction(fd: FormData) {
  const u = await requireStaff();
  const t = TEMPLATES.find((x) => x.key === fd.get("key"));
  if (!t) throw new Error("Unknown template");
  const id = await asUser(u.userId, async (tx) => {
    const [r] = await tx<{ id: string }[]>`insert into agency.automations (agency_id, name, description, trigger, conditions, actions, enabled, created_by)
      values (${u.agencyId}, ${t.name}, ${t.description}, ${t.trigger}, ${tx.json(t.conditions as never)}, ${tx.json(t.actions as never)}, false, ${u.userId}) returning id`;
    await audit(tx, u, "automation.create", "automation", r.id, { template: t.key });
    return r.id;
  });
  redirect(`/automations/${id}`);
}

export async function toggleAutomationAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const enabled = fd.get("enabled") === "1";
  await asUser(u.userId, async (tx) => { await tx`update agency.automations set enabled = ${enabled} where id = ${id}`; await audit(tx, u, enabled ? "automation.enable" : "automation.disable", "automation", id); });
  revalidatePath("/automations");
}

export async function deleteAutomationAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  await asUser(u.userId, async (tx) => { await tx`delete from agency.automations where id = ${id}`; await audit(tx, u, "automation.delete", "automation", id); });
  revalidatePath("/automations");
  redirect("/automations");
}

/** Dry run: evaluates conditions against a real lead without executing any action. */
export async function dryRunAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const q = String(fd.get("lead") ?? "").trim();
  if (!q) return fail("Type a lead name or phone");
  return asUser(u.userId, async (tx) => {
    const [a] = await tx<{ client_id: string | null; conditions: Condition[]; actions: { type: string }[] }[]>`select client_id, conditions, actions from agency.automations where id = ${id}`;
    const [l] = await tx<{ id: string; name: string; client_id: string; source: string; city: string | null; budget: number | null; interest: string | null; tags: string[]; score: number; owner_id: string | null; stage_key: string | null; last: Date }[]>`
      select l.id, l.name, l.client_id, l.source, l.city, l.budget, l.interest, l.tags, l.score, l.owner_id, s.key as stage_key, coalesce(l.last_contacted_at, l.created_at) as last
        from agency.leads l left join agency.pipeline_stages s on s.id = l.stage_id where l.name ilike ${"%" + q.replace(/[%_]/g, "") + "%"} or l.phone ilike ${"%" + q.replace(/[%_]/g, "") + "%"} order by l.created_at desc limit 1`;
    if (!a || !l) return fail("No matching lead found");
    if (a.client_id && a.client_id !== l.client_id) return ok(`${l.name}: would be SKIPPED (lead belongs to a different client).`);
    const facts: Partial<Facts> = { source: l.source, stage: l.stage_key, score: l.score, city: l.city, budget: l.budget, interest: l.interest, tags: l.tags, has_owner: Boolean(l.owner_id), idle_days: Math.floor((Date.now() - new Date(l.last).getTime()) / 864e5) };
    const pass = matches(a.conditions, facts);
    return ok(pass ? `${l.name} (score ${l.score}, ${l.source}, stage ${l.stage_key ?? "none"}): conditions MATCH → would run ${a.actions.map((x) => x.type).join(", ")}. Nothing was executed.`
      : `${l.name} (score ${l.score}, ${l.source}, stage ${l.stage_key ?? "none"}): conditions do NOT match → skipped. Nothing was executed.`);
  });
}
