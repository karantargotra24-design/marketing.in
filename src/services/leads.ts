import "server-only";
import { asUser } from "@/db/sql";
import { addActivity, findExistingLead, insertLead, rescoreLead, type NewLead } from "@/db/crm";
import { audit } from "@/db/audit";
import type { SessionUser } from "./auth";
import { runAutomations } from "./automationEngine";

export class DuplicateLeadError extends Error {
  constructor(public leadId: string, public leadName: string) { super(`This person is already a lead: ${leadName}`); }
}

/** Creates a lead as the signed-in user (RLS applies), logs it, then runs lead.created automations. Refuses duplicates. */
export async function createLead(u: SessionUser, input: NewLead, via = "manual") {
  const id = await asUser(u.userId, async (tx) => {
    const dup = await findExistingLead(tx, input.clientId, input.phone, input.email);
    if (dup) throw new DuplicateLeadError(dup.id, dup.name);
    const id = await insertLead(tx, u.agencyId, input);
    await addActivity(tx, { agencyId: u.agencyId, clientId: input.clientId, leadId: id, type: "system", body: `Lead created (${via})`, userId: u.userId });
    await audit(tx, u, "lead.create", "lead", id, { via, source: input.source });
    return id;
  });
  await runAutomations({ agencyId: u.agencyId, trigger: "lead.created", leadId: id });
  return id;
}

export async function changeStage(u: SessionUser, leadId: string, stageId: string, lostReason?: string | null) {
  const changed = await asUser(u.userId, async (tx) => {
    const [l] = await tx<{ client_id: string; stage_id: string | null }[]>`select client_id, stage_id from agency.leads where id = ${leadId}`;
    if (!l) throw new Error("Lead not found");
    if (l.stage_id === stageId) return false;
    const [s] = await tx<{ label: string; kind: string }[]>`select label, kind from agency.pipeline_stages where id = ${stageId} and client_id = ${l.client_id}`;
    if (!s) throw new Error("That stage belongs to another client");
    await tx`update agency.leads set stage_id = ${stageId}, lost_reason = ${s.kind === "lost" ? lostReason ?? null : null} where id = ${leadId}`;
    await addActivity(tx, { agencyId: u.agencyId, clientId: l.client_id, leadId, type: "stage_change",
      body: `Moved to ${s.label}${s.kind === "lost" && lostReason ? ` — ${lostReason}` : ""}`, userId: u.userId });
    await rescoreLead(tx, leadId);
    await audit(tx, u, "lead.stage", "lead", leadId, { stage: s.label });
    return true;
  });
  if (changed) await runAutomations({ agencyId: u.agencyId, trigger: "lead.stage_changed", leadId });
}

export async function logCall(u: SessionUser, leadId: string, c: { direction: string; status: string; outcome: string | null; durationSec: number; summary: string | null }) {
  await asUser(u.userId, async (tx) => {
    const [l] = await tx<{ client_id: string }[]>`select client_id from agency.leads where id = ${leadId}`;
    if (!l) throw new Error("Lead not found");
    await tx`insert into agency.calls (agency_id, client_id, lead_id, direction, handled_by, status, outcome, duration_sec, summary, user_id)
             values (${u.agencyId}, ${l.client_id}, ${leadId}, ${c.direction}, 'human', ${c.status}, ${c.outcome}, ${c.durationSec}, ${c.summary}, ${u.userId})`;
    const label = `${c.direction === "inbound" ? "Inbound" : "Outbound"} call · ${c.status.replace("_", " ")}${c.outcome ? ` · ${c.outcome.replace("_", " ")}` : ""}${c.durationSec ? ` · ${Math.round(c.durationSec / 60)} min` : ""}`;
    await addActivity(tx, { agencyId: u.agencyId, clientId: l.client_id, leadId, type: "call", body: c.summary ? `${label}\n${c.summary}` : label, userId: u.userId });
    if (c.status === "completed") await tx`update agency.leads set last_contacted_at = now() where id = ${leadId}`;
    await rescoreLead(tx, leadId);
  });
  await runAutomations({ agencyId: u.agencyId, trigger: "call.logged", leadId, callOutcome: c.outcome });
}

export async function addNote(u: SessionUser, leadId: string, type: "note" | "whatsapp" | "email" | "meeting", body: string) {
  await asUser(u.userId, async (tx) => {
    const [l] = await tx<{ client_id: string }[]>`select client_id from agency.leads where id = ${leadId}`;
    if (!l) throw new Error("Lead not found");
    await addActivity(tx, { agencyId: u.agencyId, clientId: l.client_id, leadId, type, body, userId: u.userId });
    if (type !== "note") await tx`update agency.leads set last_contacted_at = now() where id = ${leadId}`;
    await rescoreLead(tx, leadId);
  });
}
