"use client";

import { useEffect, useRef } from "react";
import { ArrowUp } from "lucide-react";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { AI_MODELS, AI_MODEL_IDS } from "@/lib/aiModels";
import { sendMessageAction, startConversationAction, updateAgentAction } from "./actions";

export function StartChat({ agents, clients, configured, defaultAgent }: { agents: { id: string; name: string }[]; clients: { id: string; name: string }[]; configured: boolean; defaultAgent?: string }) {
  return (
    <ActionForm action={startConversationAction} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Agent"><select name="agentId" defaultValue={defaultAgent ?? agents[0]?.id} className="input">{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Client context" hint="Adds that client's live pipeline and ad numbers to the prompt"><select name="clientId" defaultValue="" className="input"><option value="">None (general)</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      </div>
      <textarea name="message" rows={4} required maxLength={8000} className="input" placeholder="e.g. Plan a ₹60,000/month Meta + Google lead-gen budget for this dealership's December push" />
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12px] text-muted">{configured ? "Runs on Claude via your Anthropic key. Conversations are private to you." : "AI is not connected yet: the conversation is saved, and replies start once ANTHROPIC_API_KEY is set."}</span>
        <SubmitButton pendingText="Thinking…">Start</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function ChatComposer({ id, configured }: { id: string; configured: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { window.scrollTo({ top: document.body.scrollHeight }); }, []);
  return (
    <ActionForm action={sendMessageAction} resetOnSuccess className="sticky bottom-0 bg-bg pb-4 pt-2">
      <input type="hidden" name="id" value={id} />
      <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-surface p-2 shadow-[var(--shadow)]">
        <textarea ref={ref} name="message" rows={2} maxLength={8000} required disabled={!configured} placeholder={configured ? "Reply… (Ctrl+Enter to send)" : "Connect ANTHROPIC_API_KEY to chat"}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit(); }}
          className="min-h-[44px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[14px] outline-none placeholder:text-faint" />
        <SubmitButton size="sm" disabled={!configured} pendingText="…"><ArrowUp className="size-4" /></SubmitButton>
      </div>
    </ActionForm>
  );
}

export function AgentEditor({ a }: { a: { id: string; name: string; description: string | null; system_prompt: string; model: string; enabled: boolean } }) {
  return (
    <ActionForm action={updateAgentAction} className="grid gap-3">
      <input type="hidden" name="id" value={a.id} />
      <div className="grid gap-3 sm:grid-cols-[1fr_320px_auto] sm:items-end">
        <Field label="Name"><input name="name" defaultValue={a.name} required className="input" /></Field>
        <Field label="Model" hint={AI_MODELS.find((m) => m.id === a.model)?.price ? `${AI_MODELS.find((m) => m.id === a.model)!.price} per M tokens` : undefined}>
          <select name="model" defaultValue={AI_MODEL_IDS.includes(a.model) ? a.model : "claude-opus-5-5"} className="input">
            {AI_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label} ({m.price})</option>)}</select></Field>
        <label className="flex h-[38px] items-center gap-2 text-[13px]"><input type="checkbox" name="enabled" defaultChecked={a.enabled} className="size-4 accent-[var(--accent)]" />Enabled</label>
      </div>
      <Field label="Description"><input name="description" defaultValue={a.description ?? ""} maxLength={400} className="input" /></Field>
      <Field label="System prompt"><textarea name="system_prompt" defaultValue={a.system_prompt} rows={7} maxLength={12000} className="input font-mono text-[12.5px]" /></Field>
      <div className="flex justify-end"><SubmitButton size="sm">Save agent</SubmitButton></div>
    </ActionForm>
  );
}
