"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireStaff } from "@/services/auth";
import { sendWhatsApp } from "@/services/messaging";
import { escalateConversation, suggestReply } from "@/services/whatsapp";
import { rateLimit } from "@/lib/rateLimit";
import { fail, ok, type ActionState } from "@/lib/actionState";

const uuid = z.string().uuid();
const refresh = (leadId: string) => { revalidatePath(`/conversations/${leadId}`); revalidatePath("/conversations"); };

/** Reply from the inbox. All rules (plan, test mode, consent, STOP, 24h window) are enforced in sendWhatsApp. */
export async function replyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const leadId = uuid.parse(fd.get("leadId"));
  if (!rateLimit(`wa:${u.userId}`, 30, 60_000).ok) return fail("Too many messages, wait a minute");
  const kind = fd.get("kind") === "template" ? "template" : "text";
  const msg = kind === "text"
    ? { kind: "text" as const, text: String(fd.get("text") ?? "").trim().slice(0, 4096) }
    : { kind: "template" as const, template: String(fd.get("template") ?? "").trim().slice(0, 120), language: String(fd.get("language") ?? "en").trim().slice(0, 15) };
  if (msg.kind === "text" && !msg.text) return fail("Write a message");
  if (msg.kind === "template" && (!/^[a-z0-9_]{1,120}$/.test(msg.template) || !/^[a-zA-Z_]{2,15}$/.test(msg.language))) return fail("Pick an approved template");
  const r = await sendWhatsApp(leadId, msg, { triggeredBy: "user", userId: u.userId });
  refresh(leadId);
  return r.status === "ok" ? ok("Sent") : fail(r.detail);
}

export async function assignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const leadId = uuid.parse(fd.get("leadId"));
  const to = String(fd.get("assignee") ?? "");
  const assignee = to ? uuid.parse(to) : null;
  const err = await asUser(u.userId, async (tx) => {
    const [l] = await tx<{ client_id: string; name: string }[]>`select client_id, name from agency.leads where id = ${leadId}`;
    if (!l) return "Conversation not found";
    if (assignee) {
      const [p] = await tx<{ id: string }[]>`select id from agency.profiles where id = ${assignee} and role in ('owner','admin','member') and active`;
      if (!p) return "Pick an active team member";
    }
    await tx`insert into agency.conversation_state (lead_id, agency_id, client_id, assigned_to) values (${leadId}, ${u.agencyId}, ${l.client_id}, ${assignee})
             on conflict (lead_id) do update set assigned_to = excluded.assigned_to`;
    await tx`update agency.tasks set assignee_id = ${assignee} where lead_id = ${leadId} and status = 'open' and title = 'Reply on WhatsApp'`;
    if (assignee && assignee !== u.userId)
      await tx`insert into agency.notifications (agency_id, user_id, title, body, link) values (${u.agencyId}, ${assignee}, ${`Conversation assigned: ${l.name}`.slice(0, 200)}, ${`Assigned by ${u.fullName}`.slice(0, 500)}, ${`/conversations/${leadId}`})`;
    await audit(tx, u, "conversation.assign", "lead", leadId, { assignee });
    return null;
  });
  if (err) return fail(err);
  refresh(leadId);
  return ok(assignee ? "Assigned" : "Unassigned");
}

export async function setStatusAction(fd: FormData) {
  const u = await requireStaff();
  const leadId = uuid.parse(fd.get("leadId"));
  const status = z.enum(["open", "closed"]).parse(fd.get("status"));
  await asUser(u.userId, async (tx) => {
    const [l] = await tx<{ client_id: string }[]>`select client_id from agency.leads where id = ${leadId}`;
    if (!l) return;
    await tx`insert into agency.conversation_state (lead_id, agency_id, client_id, status, last_read_at) values (${leadId}, ${u.agencyId}, ${l.client_id}, ${status}, now())
             on conflict (lead_id) do update set status = excluded.status, last_read_at = now()`;
    if (status === "closed") await tx`update agency.tasks set status = 'done', completed_at = now() where lead_id = ${leadId} and status = 'open' and title = 'Reply on WhatsApp'`;
    await audit(tx, u, status === "closed" ? "conversation.close" : "conversation.reopen", "lead", leadId);
  });
  refresh(leadId);
}

/** Internal note: visible to the team only, never sent to the contact. */
export async function addNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const leadId = uuid.parse(fd.get("leadId"));
  const body = String(fd.get("body") ?? "").trim().slice(0, 2000);
  if (!body) return fail("Write a note");
  const err = await asUser(u.userId, async (tx) => {
    const [l] = await tx<{ client_id: string }[]>`select client_id from agency.leads where id = ${leadId}`;
    if (!l) return "Conversation not found";
    await tx`insert into agency.conversation_notes (agency_id, client_id, lead_id, user_id, body) values (${u.agencyId}, ${l.client_id}, ${leadId}, ${u.userId}, ${body})`;
    return null;
  });
  if (err) return fail(err);
  refresh(leadId);
  return ok("Note added");
}

/** AI drafts a reply; it is stored as a suggestion and sent only if a person presses Send. */
export async function suggestReplyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const leadId = uuid.parse(fd.get("leadId"));
  if (!rateLimit(`wasuggest:${u.userId}`, 20, 60 * 60_000).ok) return fail("At most 20 AI drafts per hour");
  const r = await suggestReply(u.agencyId, leadId, u.userId);
  refresh(leadId);
  if (!r.ok) return fail(r.error);
  return ok(r.escalate ? "The AI recommends a human handles this one: review and escalate if it agrees" : "Draft ready: review, edit, then send");
}

export async function sendSuggestionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const text = String(fd.get("text") ?? "").trim().replace(/^ESCALATE:\s*/i, "").slice(0, 4096);
  if (!text) return fail("The reply is empty");
  if (!rateLimit(`wa:${u.userId}`, 30, 60_000).ok) return fail("Too many messages, wait a minute");
  const s = await asUser(u.userId, async (tx) => (await tx<{ lead_id: string; status: string }[]>`select lead_id, status from agency.ai_reply_suggestions where id = ${id}`)[0]);
  if (!s || s.status !== "pending") return fail("This draft was already handled");
  const r = await sendWhatsApp(s.lead_id, { kind: "text", text }, { triggeredBy: "user", userId: u.userId });
  await asUser(u.userId, async (tx) => {
    await tx`update agency.ai_reply_suggestions set status = ${r.status === "ok" ? "sent" : "failed"}, detail = ${r.status === "ok" ? null : r.detail.slice(0, 500)},
             body = ${text}, decided_by = ${u.userId}, decided_at = now() where id = ${id}`;
    await audit(tx, u, "conversation.ai_reply", "lead", s.lead_id, { status: r.status });
  });
  refresh(s.lead_id);
  return r.status === "ok" ? ok("Sent") : fail(r.detail);
}

export async function rejectSuggestionAction(fd: FormData) {
  const u = await requireStaff();
  const id = uuid.parse(fd.get("id"));
  const leadId = await asUser(u.userId, async (tx) => {
    const [s] = await tx<{ lead_id: string }[]>`update agency.ai_reply_suggestions set status = 'rejected', decided_by = ${u.userId}, decided_at = now() where id = ${id} and status = 'pending' returning lead_id`;
    return s?.lead_id;
  });
  if (leadId) refresh(leadId);
}

/** Hands the conversation to the Super Admin: high-priority task, notification, assignment. Sends nothing to the contact. */
export async function escalateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const leadId = uuid.parse(fd.get("leadId"));
  const reason = String(fd.get("reason") ?? "").trim().slice(0, 300) || "Needs a senior person";
  const suggestion = fd.get("suggestionId") ? uuid.parse(fd.get("suggestionId")) : null;
  await asUser(u.userId, async (tx) => {
    await escalateConversation(tx, u.agencyId, leadId, reason, u.userId);
    if (suggestion) await tx`update agency.ai_reply_suggestions set status = 'escalated', decided_by = ${u.userId}, decided_at = now() where id = ${suggestion} and status = 'pending'`;
    await audit(tx, u, "conversation.escalate", "lead", leadId, { reason });
  });
  refresh(leadId);
  return ok("Escalated to the Super Admin");
}
