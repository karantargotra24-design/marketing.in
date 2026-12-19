"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { addActivity, deleteLead, findExistingLead, insertLead, insertTask, rescoreLead, updateLead, type CustomField } from "@/db/crm";
import { audit } from "@/db/audit";
import { requireStaff } from "@/services/auth";
import { addNote, changeStage, createLead, DuplicateLeadError, logCall } from "@/services/leads";
import { callSchema, fd2obj, leadSchema, taskSchema } from "@/services/schemas";
import { qualifyLeadWithAi } from "@/services/aiService";
import { LEAD_ALIASES, mapHeaders, normaliseSource, parseCsv, toNumber } from "@/services/csv";
import { fail, ok, type ActionState } from "@/lib/actionState";
import { rateLimit } from "@/lib/rateLimit";
import { sendEmail as sendEmailSvc, sendWhatsApp as sendWhatsAppSvc } from "@/services/messaging";
import { startAiCall } from "@/services/voice";
import { parseIstInput } from "@/lib/format";

const uuid = z.string().uuid();

function customFrom(fd: FormData) {
  const custom: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("cf_") && typeof v === "string" && v.trim()) custom[k.slice(3)] = v.trim().slice(0, 300);
  return custom;
}

export async function createLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = leadSchema.safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  let id: string;
  try { id = await createLead(u, { ...p.data, custom: customFrom(fd) }); }
  catch (e) { return fail(e instanceof DuplicateLeadError ? `${e.message}. Open it from Leads (search by phone) instead of creating a duplicate.` : e instanceof Error ? e.message : "Could not add lead"); }
  revalidatePath("/leads");
  redirect(`/leads/${id}`);
}

export async function updateLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const p = leadSchema.omit({ stageKey: true }).safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  const nf = String(fd.get("next_follow_up_at") ?? "");
  try {
    await asUser(u.userId, async (tx) => {
      await updateLead(tx, id, { name: p.data.name, phone: p.data.phone, email: p.data.email, city: p.data.city, source: p.data.source, interest: p.data.interest,
        budget: p.data.budget, value: p.data.value, owner_id: p.data.ownerId, tags: p.data.tags, custom: customFrom(fd),
        next_follow_up_at: parseIstInput(nf) });
      await rescoreLead(tx, id);
      await audit(tx, u, "lead.update", "lead", id);
    });
  } catch (e) { return fail(e instanceof Error ? e.message : "Could not save"); }
  revalidatePath(`/leads/${id}`);
  return ok("Lead saved");
}

export async function moveStageAction(fd: FormData) {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id")), stageId = uuid.parse(fd.get("stageId"));
  await changeStage(u, id, stageId, (fd.get("lostReason") as string | null)?.slice(0, 300) || null);
  revalidatePath(`/leads/${id}`); revalidatePath("/leads");
}

/** Used by the drag-and-drop board. */
export async function moveStageJson(leadId: string, stageId: string): Promise<{ ok: boolean; error?: string }> {
  const u = await requireStaff();
  if (!uuid.safeParse(leadId).success || !uuid.safeParse(stageId).success) return { ok: false, error: "Invalid id" };
  try { await changeStage(u, leadId, stageId); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Failed" }; }
  revalidatePath("/leads");
  return { ok: true };
}

export async function logCallAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const p = callSchema.safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  await logCall(u, id, { direction: p.data.direction, status: p.data.status, outcome: p.data.outcome, durationSec: Math.round(p.data.durationMin * 60), summary: p.data.summary });
  revalidatePath(`/leads/${id}`);
  return ok("Call logged");
}

export async function addNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const type = z.enum(["note", "whatsapp", "email", "meeting"]).parse(fd.get("type") ?? "note");
  const body = String(fd.get("body") ?? "").trim();
  if (!body) return fail("Write something first");
  await addNote(u, id, type, body.slice(0, 4000));
  revalidatePath(`/leads/${id}`);
  return ok();
}

export async function addTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = taskSchema.safeParse(fd2obj(fd));
  if (!p.success) return fail(p.error.issues[0].message);
  await asUser(u.userId, async (tx) => {
    let clientId = p.data.clientId;
    if (p.data.leadId) { const [l] = await tx<{ client_id: string }[]>`select client_id from agency.leads where id = ${p.data.leadId}`; clientId = l?.client_id ?? null; }
    const id = await insertTask(tx, { agencyId: u.agencyId, clientId, leadId: p.data.leadId, title: p.data.title, dueAt: p.data.dueAt, assigneeId: p.data.assigneeId ?? u.userId, priority: p.data.priority, createdBy: u.userId });
    await audit(tx, u, "task.create", "task", id);
  });
  revalidatePath("/tasks"); if (p.data.leadId) revalidatePath(`/leads/${p.data.leadId}`);
  return ok("Task added");
}

export async function aiQualifyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const r = await asUser(u.userId, (tx) => qualifyLeadWithAi(tx, u.agencyId, id));
  revalidatePath(`/leads/${id}`);
  return r.ok ? ok("AI assessment added to the timeline") : fail(r.error);
}

export async function deleteLeadAction(fd: FormData) {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  await asUser(u.userId, async (tx) => { await deleteLead(tx, id); await audit(tx, u, "lead.delete", "lead", id); });
  revalidatePath("/leads");
  redirect("/leads");
}

/** CSV import (no automations fire): maps common headers (including Meta lead-form exports), validates each row, reports skipped rows. */
export async function importLeadsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const clientId = uuid.safeParse(fd.get("clientId"));
  if (!clientId.success) return fail("Choose a client");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a CSV file");
  if (file.size > 2_000_000) return fail("File too large (max 2 MB)");
  const rows = parseCsv(await file.text());
  if (rows.length < 2) return fail("The file has no data rows");
  const map = mapHeaders(rows[0], LEAD_ALIASES);
  if (map.name == null) return fail("Could not find a Name column");
  const fields = await asUser(u.userId, async (tx) => (await tx<{ custom_fields: CustomField[] }[]>`select custom_fields from agency.clients where id = ${clientId.data}`)[0]?.custom_fields ?? []);
  const header = rows[0].map((h) => h.toLowerCase().trim());
  let created = 0, merged = 0; const errors: string[] = [];
  for (const [i, r] of rows.slice(1, 2001).entries()) {
    const get = (k: string) => (map[k] != null ? r[map[k]]?.trim() : undefined);
    const custom: Record<string, string> = {};
    for (const f of fields) { const idx = header.indexOf(f.label.toLowerCase()); if (idx >= 0 && r[idx]?.trim()) custom[f.key] = r[idx].trim(); }
    const p = leadSchema.safeParse({ clientId: clientId.data, name: get("name") ?? "", phone: get("phone") ?? "", email: get("email") ?? "", city: get("city") ?? "",
      source: normaliseSource(get("source") ?? String(fd.get("defaultSource") ?? "other")), interest: get("interest") ?? "", budget: get("budget") ? String(toNumber(get("budget"))) : "" });
    if (!p.success) { errors.push(`Row ${i + 2}: ${p.error.issues[0].message}`); continue; }
    const isNew = await asUser(u.userId, async (tx) => {
      const dup = await findExistingLead(tx, clientId.data, p.data.phone, p.data.email);
      if (dup) { await addActivity(tx, { agencyId: u.agencyId, clientId: clientId.data, leadId: dup.id, type: "system", body: "Repeat enquiry found in CSV import (not duplicated)", userId: u.userId }); return false; }
      await insertLead(tx, u.agencyId, { ...p.data, ownerId: null, stageKey: null, custom });
      return true;
    });
    if (isNew) created++; else merged++;
  }
  await asUser(u.userId, (tx) => audit(tx, u, "lead.import", "client", clientId.data, { created, merged, skipped: errors.length }));
  // Bulk imports deliberately do NOT fire lead.created automations (avoids mass WhatsApp/email to old contacts).
  revalidatePath("/leads");
  const mergedNote = merged ? ` ${merged} already existed (logged as repeat enquiries, not duplicated).` : "";
  return created || merged ? ok(`Imported ${created} lead${created === 1 ? "" : "s"}.${mergedNote}${errors.length ? ` Skipped ${errors.length}: ${errors.slice(0, 3).join("; ")}` : ""}`) : fail(`Nothing imported. ${errors.slice(0, 3).join("; ")}`);
}

// ---------- Phase 2: messaging, consent, AI calls ----------

export async function sendWhatsAppAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const kind = fd.get("kind") === "text" ? "text" : "template";
  if (!rateLimit(`wa:${u.userId}`, 30, 60_000).ok) return fail("Too many messages, wait a minute");
  const msg = kind === "text"
    ? { kind: "text" as const, text: String(fd.get("text") ?? "").trim().slice(0, 4096) }
    : { kind: "template" as const, template: String(fd.get("template") ?? "").trim().slice(0, 120), language: String(fd.get("language") ?? "en").trim().slice(0, 10) };
  if ((msg.kind === "text" && !msg.text) || (msg.kind === "template" && !/^[a-z0-9_]{1,120}$/.test(msg.template))) return fail(msg.kind === "text" ? "Write a message" : "Template name: lowercase letters, numbers, underscores");
  const r = await sendWhatsAppSvc(id, msg, { triggeredBy: "user", userId: u.userId });
  revalidatePath(`/leads/${id}`);
  return r.status === "ok" ? ok(r.detail) : fail(r.detail);
}

export async function sendEmailAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const subject = String(fd.get("subject") ?? "").trim().slice(0, 200), body = String(fd.get("body") ?? "").trim().slice(0, 4000);
  if (!subject || !body) return fail("Subject and message are required");
  if (!rateLimit(`em:${u.userId}`, 30, 60_000).ok) return fail("Too many emails, wait a minute");
  const r = await sendEmailSvc(id, subject, body, { triggeredBy: "user", userId: u.userId });
  revalidatePath(`/leads/${id}`);
  return r.status === "ok" ? ok(r.detail) : fail(r.detail);
}

export async function setConsentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const wa = fd.get("whatsapp_opt_in") === "on", call = fd.get("call_consent") === "on";
  const source = String(fd.get("source") ?? "").trim().slice(0, 120);
  const res = await asUser(u.userId, async (tx) => {
    const [l] = await tx<{ client_id: string; whatsapp_opt_in: boolean; call_consent: boolean }[]>`select client_id, whatsapp_opt_in, call_consent from agency.leads where id = ${id}`;
    if (!l) throw new Error("Lead not found");
    if (((wa && !l.whatsapp_opt_in) || (call && !l.call_consent)) && !source) throw new Error("NEED_SOURCE");
    await tx`update agency.leads set whatsapp_opt_in = ${wa}, call_consent = ${call},
      whatsapp_opt_in_source = ${wa && !l.whatsapp_opt_in ? source : tx`whatsapp_opt_in_source`}, whatsapp_opted_out_at = ${wa ? null : tx`whatsapp_opted_out_at`} where id = ${id}`;
    await addActivity(tx, { agencyId: u.agencyId, clientId: l.client_id, leadId: id, type: "system", userId: u.userId,
      body: `Consent updated: WhatsApp ${wa ? "opted in" : "not opted in"}, calls ${call ? "allowed" : "not allowed"}${source ? ` (source: ${source})` : ""}` });
    await audit(tx, u, "lead.consent", "lead", id, { whatsapp: wa, call, source });
  }).catch((e) => { if (e instanceof Error && e.message === "NEED_SOURCE") return "NEED_SOURCE"; throw e; });
  if (res === "NEED_SOURCE") return fail("Record where consent came from (e.g. 'form checkbox 29 Nov', 'verbal on call')");
  revalidatePath(`/leads/${id}`);
  return ok("Consent saved");
}

export async function startAiCallAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id")), agentId = uuid.safeParse(fd.get("voiceAgentId"));
  if (!agentId.success) return fail("Choose a voice agent");
  if (!rateLimit(`call:${u.userId}`, 10, 60_000).ok) return fail("Too many calls, wait a minute");
  const r = await startAiCall(id, agentId.data, u.userId);
  revalidatePath(`/leads/${id}`);
  return r.ok ? ok(r.detail) : fail(r.detail);
}
