"use client";

import { useState } from "react";
import { Phone, Sparkles } from "lucide-react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field, SOURCE_LABELS, cx } from "@/ui/kit";
import type { CustomField, Lead } from "@/db/crm";
import { addNoteAction, addTaskAction, aiQualifyAction, logCallAction, updateLeadAction } from "../actions";

const toLocal = (d: Date | string | null) => (d ? new Date(new Date(d).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export function LeadEditForm({ lead, staff, fields }: { lead: Lead; staff: { id: string; name: string }[]; fields: CustomField[] }) {
  return (
    <ActionForm action={updateLeadAction} className="grid gap-3.5 sm:grid-cols-2">
      <input type="hidden" name="id" value={lead.id} /><input type="hidden" name="clientId" value={lead.client_id} />
      <Field label="Name"><input name="name" required defaultValue={lead.name} className="input" /></Field>
      <Field label="Phone"><input name="phone" defaultValue={lead.phone ?? ""} className="input" /></Field>
      <Field label="Email"><input name="email" type="email" defaultValue={lead.email ?? ""} className="input" /></Field>
      <Field label="City"><input name="city" defaultValue={lead.city ?? ""} className="input" /></Field>
      <Field label="Source"><select name="source" defaultValue={lead.source} className="input">{Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Owner"><select name="ownerId" defaultValue={lead.owner_id ?? ""} className="input"><option value="">Unassigned</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="Interested in"><input name="interest" defaultValue={lead.interest ?? ""} className="input" /></Field>
      <Field label="Budget (₹)"><input name="budget" type="number" min={0} defaultValue={lead.budget ?? ""} className="input" /></Field>
      <Field label="Deal value (₹)"><input name="value" type="number" min={0} defaultValue={lead.value ?? ""} className="input" /></Field>
      <Field label="Next follow-up"><input name="next_follow_up_at" type="datetime-local" defaultValue={toLocal(lead.next_follow_up_at)} className="input" /></Field>
      <Field label="Tags" className="sm:col-span-2" hint="Comma separated"><input name="tags" defaultValue={lead.tags.join(", ")} className="input" /></Field>
      {fields.map((f) => (
        <Field key={f.key} label={f.label}>
          {f.type === "select" ? (
            <select name={`cf_${f.key}`} defaultValue={lead.custom[f.key] ?? ""} className="input"><option value="">—</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</select>
          ) : <input name={`cf_${f.key}`} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} defaultValue={lead.custom[f.key] ?? ""} className="input" />}
        </Field>
      ))}
      <div className="flex justify-end sm:col-span-2"><SubmitButton>Save</SubmitButton></div>
    </ActionForm>
  );
}

const TYPES = [["note", "Note"], ["whatsapp", "WhatsApp"], ["email", "Email"], ["meeting", "Meeting"]] as const;
export function Composer({ leadId }: { leadId: string }) {
  const [type, setType] = useState<(typeof TYPES)[number][0]>("note");
  return (
    <ActionForm action={addNoteAction} resetOnSuccess className="rounded-xl border border-line bg-surface p-3">
      <input type="hidden" name="id" value={leadId} /><input type="hidden" name="type" value={type} />
      <div className="mb-2 flex gap-1">{TYPES.map(([k, l]) => (
        <button key={k} type="button" onClick={() => setType(k)} className={cx("rounded-md px-2.5 py-1 text-[12.5px]", type === k ? "bg-ink text-surface" : "text-muted hover:bg-surface-2")}>{l}</button>
      ))}</div>
      <textarea name="body" rows={2} maxLength={4000} required className="input border-0 px-1 shadow-none focus:shadow-none" placeholder={type === "note" ? "Add an internal note…" : `Log a ${type} conversation (what was said, what's next)…`} />
      <div className="mt-2 flex items-center justify-between"><span className="text-[12px] text-faint">{type === "note" ? "Internal only" : "Counts as contact: updates last-contacted and score"}</span><SubmitButton size="sm">Add</SubmitButton></div>
    </ActionForm>
  );
}

export function LogCallModal({ leadId }: { leadId: string }) {
  return (
    <Modal trigger={<><Phone className="size-4" />Log call</>} triggerVariant="secondary" title="Log a call" description="Outcome feeds the lead score and can trigger 'call.logged' automations.">
      {() => (
        <ActionForm action={logCallAction} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={leadId} />
          <Field label="Direction"><select name="direction" className="input"><option value="outbound">Outbound</option><option value="inbound">Inbound</option></select></Field>
          <Field label="Status"><select name="status" className="input"><option value="completed">Connected</option><option value="no_answer">No answer</option><option value="busy">Busy</option><option value="voicemail">Voicemail</option><option value="failed">Failed</option></select></Field>
          <Field label="Outcome"><select name="outcome" className="input"><option value="">—</option><option value="interested">Interested</option><option value="callback">Call back later</option><option value="booked">Booked / visit fixed</option><option value="not_interested">Not interested</option><option value="wrong_number">Wrong number</option><option value="other">Other</option></select></Field>
          <Field label="Duration (minutes)"><input name="durationMin" type="number" min={0} step="0.5" defaultValue={0} className="input" /></Field>
          <Field label="Summary" className="sm:col-span-2"><textarea name="summary" rows={3} maxLength={4000} className="input" placeholder="Wants on-road price for Creta SX, exchange of 2017 i20, visit on Saturday" /></Field>
          <div className="flex justify-end sm:col-span-2"><SubmitButton>Log call</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function AddTaskForm({ leadId, staff, me }: { leadId: string; staff: { id: string; name: string }[]; me: string }) {
  return (
    <ActionForm action={addTaskAction} resetOnSuccess className="flex flex-col gap-2.5 p-4">
      <input type="hidden" name="leadId" value={leadId} />
      <input name="title" required maxLength={200} placeholder="Follow-up task…" className="input" />
      <div className="grid grid-cols-2 gap-2">
        <input name="dueAt" type="datetime-local" aria-label="Due" className="input" />
        <select name="assigneeId" defaultValue={me} aria-label="Assignee" className="input">{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>
      <div className="flex justify-end"><SubmitButton size="sm" variant="secondary">Add task</SubmitButton></div>
    </ActionForm>
  );
}

export function AiQualifyButton({ leadId, configured }: { leadId: string; configured: boolean }) {
  if (!configured) return <span title="Set ANTHROPIC_API_KEY to enable" className="inline-flex h-[38px] cursor-not-allowed items-center gap-1.5 rounded-lg border border-line px-3.5 text-sm text-faint"><Sparkles className="size-4" />AI qualify (needs API key)</span>;
  return (
    <ActionForm action={aiQualifyAction}>
      <input type="hidden" name="id" value={leadId} />
      <SubmitButton variant="secondary" pendingText="Thinking…"><Sparkles className="size-4" />AI qualify</SubmitButton>
    </ActionForm>
  );
}
