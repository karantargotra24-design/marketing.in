"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { btn, cx } from "@/ui/kit";
import { addNoteAction, assignAction, escalateAction, rejectSuggestionAction, replyAction, sendSuggestionAction, setStatusAction, suggestReplyAction } from "./actions";

export function Composer({ leadId, windowOpen, disabled, templates }: { leadId: string; windowOpen: boolean; disabled?: boolean; templates: { name: string; language: string }[] }) {
  const [kind, setKind] = useState<"text" | "template">(windowOpen ? "text" : "template");
  const [tpl, setTpl] = useState(templates[0] ? `${templates[0].name}|${templates[0].language}` : "");
  const [name, language] = tpl.split("|");
  return (
    <ActionForm action={replyAction} resetOnSuccess className="flex flex-col gap-2">
      <input type="hidden" name="leadId" value={leadId} /><input type="hidden" name="kind" value={kind} />
      <div className="flex items-center gap-1">
        {(["text", "template"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={cx("rounded-md px-2.5 py-1 text-[12.5px]", kind === k ? "bg-ink text-surface" : "text-muted hover:bg-surface-2")}>
            {k === "text" ? "Reply" : "Template"}
          </button>
        ))}
        {kind === "text" && !windowOpen && <span className="ml-2 text-[12px] text-warn">Outside the 24h window: WhatsApp only accepts a template</span>}
      </div>
      {kind === "text" ? (
        <div className="flex items-end gap-2">
          <label htmlFor="reply-text" className="sr-only">Reply</label>
          <textarea id="reply-text" name="text" rows={2} maxLength={4096} placeholder="Write a reply…" className="input min-h-[44px] flex-1" disabled={disabled}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit(); }} />
          <SubmitButton size="sm" disabled={disabled} pendingText="Sending…">Send</SubmitButton>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {templates.length ? (
            <>
              <label htmlFor="reply-tpl" className="sr-only">Template</label>
              <select id="reply-tpl" value={tpl} onChange={(e) => setTpl(e.target.value)} className="input h-9 flex-1" disabled={disabled}>
                {templates.map((t) => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
              </select>
              <input type="hidden" name="template" value={name ?? ""} /><input type="hidden" name="language" value={language ?? ""} />
            </>
          ) : (
            <>
              <input name="template" placeholder="approved_template_name" aria-label="Template name" className="input h-9 flex-1" disabled={disabled} />
              <input name="language" defaultValue="en_US" aria-label="Language" className="input h-9 w-24" disabled={disabled} />
            </>
          )}
          <SubmitButton size="sm" disabled={disabled} pendingText="Sending…">Send template</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function Suggestions({ leadId, pending, aiReady, canSend }: { leadId: string; pending: { id: string; body: string }[]; aiReady: boolean; canSend: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {pending.map((s) => {
        const escalate = /^ESCALATE:/i.test(s.body);
        return (
          <div key={s.id} className="rounded-lg border border-line p-2.5">
            {escalate && <p className="mb-1.5 text-[12px] font-medium text-warn">The AI suggests a person handles this.</p>}
            <ActionForm action={sendSuggestionAction} className="flex flex-col gap-2">
              <input type="hidden" name="id" value={s.id} />
              <label htmlFor={`sg-${s.id}`} className="sr-only">Draft reply</label>
              <textarea id={`sg-${s.id}`} name="text" rows={4} maxLength={4096} defaultValue={s.body.replace(/^ESCALATE:\s*/i, "")} className="input text-[13px]" />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <SubmitButton size="sm" disabled={!canSend} pendingText="Sending…">Approve & send</SubmitButton>
              </div>
            </ActionForm>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <form action={rejectSuggestionAction}><input type="hidden" name="id" value={s.id} /><button className={btn("ghost", "sm")}>Discard</button></form>
              <ActionForm action={escalateAction}>
                <input type="hidden" name="leadId" value={leadId} /><input type="hidden" name="suggestionId" value={s.id} />
                <input type="hidden" name="reason" value={escalate ? s.body.replace(/^ESCALATE:\s*/i, "").split("\n")[0].slice(0, 200) : "AI draft needs review"} />
                <SubmitButton size="sm" variant="secondary">Escalate</SubmitButton>
              </ActionForm>
            </div>
          </div>
        );
      })}
      {!canSend && pending.length > 0 && <p className="text-[12px] text-muted">Sending is blocked right now (24h window, opt-out or test mode). You can still edit, escalate or discard.</p>}
      <ActionForm action={suggestReplyAction}>
        <input type="hidden" name="leadId" value={leadId} />
        <SubmitButton size="sm" variant="secondary" disabled={!aiReady} pendingText="Drafting…">{pending.length ? "Draft another" : "Draft a reply with AI"}</SubmitButton>
        {!aiReady && <p className="mt-2 text-[12px] text-muted">Connect a free AI provider (FREE_AI_API_KEY) in Integrations to draft replies.</p>}
      </ActionForm>
    </div>
  );
}

export function AssignForm({ leadId, current, staff }: { leadId: string; current: string; staff: { id: string; name: string }[] }) {
  return (
    <ActionForm action={assignAction} className="flex items-center gap-2">
      <input type="hidden" name="leadId" value={leadId} />
      <label htmlFor="assignee" className="sr-only">Assignee</label>
      <select id="assignee" name="assignee" defaultValue={current} className="input h-8 flex-1 py-0 text-[13px]">
        <option value="">Unassigned</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <SubmitButton size="sm" variant="secondary">Save</SubmitButton>
    </ActionForm>
  );
}

export function NoteForm({ leadId }: { leadId: string }) {
  return (
    <ActionForm action={addNoteAction} resetOnSuccess className="flex flex-col gap-2">
      <input type="hidden" name="leadId" value={leadId} />
      <label htmlFor="note" className="sr-only">Note</label>
      <textarea id="note" name="body" rows={2} maxLength={2000} placeholder="Add a note for the team…" className="input text-[13px]" />
      <div className="flex justify-end"><SubmitButton size="sm" variant="secondary">Add note</SubmitButton></div>
    </ActionForm>
  );
}

export function EscalateForm({ leadId }: { leadId: string }) {
  return (
    <ActionForm action={escalateAction} resetOnSuccess className="flex flex-col gap-2">
      <input type="hidden" name="leadId" value={leadId} />
      <label htmlFor="esc-reason" className="sr-only">Reason</label>
      <input id="esc-reason" name="reason" maxLength={300} placeholder="Reason, e.g. price negotiation" className="input h-8 text-[13px]" />
      <div className="flex justify-end"><SubmitButton size="sm" variant="secondary">Escalate</SubmitButton></div>
    </ActionForm>
  );
}

export function StatusButton({ leadId, status }: { leadId: string; status: "open" | "closed" }) {
  return (
    <form action={setStatusAction}>
      <input type="hidden" name="leadId" value={leadId} /><input type="hidden" name="status" value={status === "open" ? "closed" : "open"} />
      <button className={btn("secondary", "sm")}>{status === "open" ? "Close conversation" : "Reopen"}</button>
    </form>
  );
}
