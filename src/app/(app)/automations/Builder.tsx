"use client";

import { useState } from "react";
import { ArrowDown, Plus, Trash2, Zap, Filter, Play } from "lucide-react";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { Card, Field, cx } from "@/ui/kit";
import { ACTION_LABELS, FIELDS, OPS, TRIGGERS, type Action, type Condition, type Trigger } from "@/services/automationRules";
import { dryRunAction, saveAutomationAction } from "./actions";

type Initial = { id?: string; name: string; description: string; clientId: string | null; trigger: Trigger; conditions: Condition[]; actions: Action[]; enabled: boolean };
type Opt = { id: string; name: string };

const DEFAULTS: Record<Action["type"], Action> = {
  assign_owner: { type: "assign_owner", mode: "round_robin" }, create_task: { type: "create_task", title: "Follow up", dueInHours: 2, priority: "normal" },
  set_stage: { type: "set_stage", stageKey: "contacted" }, add_tag: { type: "add_tag", tag: "" }, add_note: { type: "add_note", text: "" },
  notify: { type: "notify", to: "owner_of_lead", message: "" }, set_follow_up: { type: "set_follow_up", inHours: 24 },
  send_webhook: { type: "send_webhook", url: "https://" }, send_whatsapp: { type: "send_whatsapp", template: "", language: "en" },
  send_email: { type: "send_email", subject: "", body: "Hi {{name}}," }, ai_qualify: { type: "ai_qualify" },
};
const NEEDS: Partial<Record<Action["type"], string>> = { send_whatsapp: "Needs WhatsApp Cloud API credentials", send_email: "Needs email (Hostinger mailbox SMTP)", ai_qualify: "Needs an AI provider (FREE_AI_API_KEY or ANTHROPIC_API_KEY)" };

function Step({ icon, label, children, tone = "neutral" }: { icon: React.ReactNode; label: string; children: React.ReactNode; tone?: "accent" | "neutral" }) {
  return (
    <Card className="relative">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <span className={cx("grid size-6 place-items-center rounded-md", tone === "accent" ? "bg-accent-fill text-white" : "bg-surface-2 text-muted")}>{icon}</span>
        <span className="text-[13px] font-semibold">{label}</span>
      </div>
      <div className="p-4">{children}</div>
    </Card>
  );
}
const Connector = () => <div className="flex justify-center py-1.5 text-faint"><ArrowDown className="size-4" /></div>;

export function Builder({ initial, clients, staff, stages }: { initial: Initial; clients: Opt[]; staff: Opt[]; stages: string[] }) {
  const [s, set] = useState(initial);
  const upd = <K extends keyof Initial>(k: K, v: Initial[K]) => set((x) => ({ ...x, [k]: v }));
  const setCond = (i: number, c: Partial<Condition>) => upd("conditions", s.conditions.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const setAct = (i: number, a: Partial<Action>) => upd("actions", s.actions.map((x, j) => (j === i ? ({ ...x, ...a } as Action) : x)));
  const payload = JSON.stringify({ ...s, id: undefined });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <ActionForm action={saveAutomationAction} className="flex flex-col">
        <input type="hidden" name="id" value={s.id ?? ""} /><input type="hidden" name="payload" value={payload} />
        <Card className="mb-3 grid gap-3 p-4 sm:grid-cols-2">
          <Field label="Name"><input value={s.name} onChange={(e) => upd("name", e.target.value)} required maxLength={120} className="input" /></Field>
          <Field label="Applies to"><select value={s.clientId ?? ""} onChange={(e) => upd("clientId", e.target.value || null)} className="input"><option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Description" className="sm:col-span-2"><input value={s.description} onChange={(e) => upd("description", e.target.value)} maxLength={400} className="input" /></Field>
        </Card>

        <Step icon={<Zap className="size-3.5" />} label="When" tone="accent">
          <select value={s.trigger} onChange={(e) => upd("trigger", e.target.value as Trigger)} className="input">{Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{k} — {v}</option>)}</select>
        </Step>
        <Connector />
        <Step icon={<Filter className="size-3.5" />} label={s.conditions.length ? "Only if all of these are true" : "Conditions (optional)"}>
          <div className="flex flex-col gap-2">
            {s.conditions.map((c, i) => (
              <div key={i} className="grid grid-cols-[1fr_130px_1fr_auto] gap-2">
                <select aria-label="Field" value={c.field} onChange={(e) => setCond(i, { field: e.target.value as Condition["field"] })} className="input">{Object.entries(FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <select aria-label="Operator" value={c.op} onChange={(e) => setCond(i, { op: e.target.value as Condition["op"] })} className="input">{Object.entries(OPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <input aria-label="Value" value={c.value} onChange={(e) => setCond(i, { value: e.target.value })} className="input" placeholder={c.field === "source" ? "meta_ads" : c.field === "stage" ? stages[0] ?? "new" : "value"} list={c.field === "stage" ? "stage-keys" : c.field === "source" ? "source-keys" : undefined} />
                <button type="button" aria-label="Remove condition" onClick={() => upd("conditions", s.conditions.filter((_, j) => j !== i))} className="grid size-[38px] place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-bad"><Trash2 className="size-4" /></button>
              </div>
            ))}
            <button type="button" onClick={() => upd("conditions", [...s.conditions, { field: "source", op: "eq", value: "" }])} className="inline-flex w-fit items-center gap-1 text-[13px] text-muted hover:text-ink"><Plus className="size-3.5" />Add condition</button>
            <datalist id="stage-keys">{stages.map((k) => <option key={k} value={k} />)}</datalist>
            <datalist id="source-keys">{["meta_ads", "google_ads", "website", "whatsapp", "walk_in", "referral", "marketplace", "phone_call", "instagram", "other"].map((k) => <option key={k} value={k} />)}</datalist>
          </div>
        </Step>
        {s.actions.map((a, i) => (
          <div key={i}>
            <Connector />
            <Step icon={<span className="num text-[11px] font-bold">{i + 1}</span>} label={ACTION_LABELS[a.type]}>
              <div className="flex flex-col gap-2.5">
                <div className="flex gap-2">
                  <select aria-label="Action type" value={a.type} onChange={(e) => upd("actions", s.actions.map((x, j) => (j === i ? DEFAULTS[e.target.value as Action["type"]] : x)))} className="input">{Object.entries(ACTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <button type="button" aria-label="Remove action" onClick={() => upd("actions", s.actions.filter((_, j) => j !== i))} className="grid size-[38px] shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-bad"><Trash2 className="size-4" /></button>
                </div>
                <ActionParams a={a} set={(p) => setAct(i, p)} staff={staff} stages={stages} />
                {NEEDS[a.type] && <p className="text-[12px] text-warn">{NEEDS[a.type]} — skipped (and logged) until connected.</p>}
              </div>
            </Step>
          </div>
        ))}
        <Connector />
        <button type="button" onClick={() => upd("actions", [...s.actions, DEFAULTS.create_task])} className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong text-[13px] text-muted hover:border-ink hover:text-ink"><Plus className="size-4" />Add action</button>
        <div className="mt-5 flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={s.enabled} onChange={(e) => upd("enabled", e.target.checked)} className="size-4 accent-[var(--accent)]" />Enabled</label>
          <SubmitButton pendingText="Saving…">Save automation</SubmitButton>
        </div>
      </ActionForm>

      <aside className="flex flex-col gap-4">
        {s.id && (
          <Card className="p-4">
            <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><Play className="size-3.5" />Dry run</p>
            <p className="mb-3 text-[12.5px] text-muted">Check the saved conditions against a real lead. No action is executed.</p>
            <ActionForm action={dryRunAction} className="flex flex-col gap-2"><input type="hidden" name="id" value={s.id} />
              <input name="lead" placeholder="Lead name or phone" className="input" /><SubmitButton size="sm" variant="secondary">Test</SubmitButton></ActionForm>
          </Card>
        )}
        <Card className="p-4 text-[12.5px] text-muted">
          <p className="mb-1.5 text-[13px] font-semibold text-ink">How it runs</p>
          <ul className="list-disc space-y-1 pl-4">
            <li>Runs instantly on the event; scheduled triggers (stale, overdue) run when the scheduler calls /api/cron.</li>
            <li>Each action is logged with its result in the run log. One failing action doesn&apos;t stop the next.</li>
            <li>Moving a stage can trigger stage automations (max 3 levels, to prevent loops).</li>
            <li>CSV imports never fire automations.</li>
          </ul>
        </Card>
      </aside>
    </div>
  );
}

function ActionParams({ a, set, staff, stages }: { a: Action; set: (p: Partial<Action>) => void; staff: Opt[]; stages: string[] }) {
  const inp = "input";
  switch (a.type) {
    case "assign_owner": return (
      <div className="grid grid-cols-2 gap-2">
        <select value={a.mode} onChange={(e) => set({ mode: e.target.value as "round_robin" | "user" })} className={inp}><option value="round_robin">Round robin (fewest leads today)</option><option value="user">Specific person</option></select>
        {a.mode === "user" && <select value={a.userId ?? ""} onChange={(e) => set({ userId: e.target.value || undefined })} className={inp}><option value="">Choose…</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
      </div>);
    case "create_task": return (
      <div className="grid grid-cols-[1fr_110px_110px] gap-2">
        <input value={a.title} onChange={(e) => set({ title: e.target.value })} className={inp} placeholder="Task title" />
        <input type="number" min={0} value={a.dueInHours} onChange={(e) => set({ dueInHours: Number(e.target.value) })} className={inp} aria-label="Due in hours" title="Due in hours" />
        <select value={a.priority} onChange={(e) => set({ priority: e.target.value as "low" | "normal" | "high" })} className={inp}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select>
      </div>);
    case "set_stage": return <input value={a.stageKey} onChange={(e) => set({ stageKey: e.target.value })} list="stage-keys" className={inp} placeholder={`Stage key, e.g. ${stages.slice(0, 3).join(", ")}`} />;
    case "add_tag": return <input value={a.tag} onChange={(e) => set({ tag: e.target.value })} className={inp} placeholder="Tag" />;
    case "add_note": return <textarea value={a.text} onChange={(e) => set({ text: e.target.value })} rows={2} className={inp} />;
    case "notify": return (
      <div className="grid grid-cols-[180px_1fr] gap-2">
        <select value={a.to} onChange={(e) => set({ to: e.target.value as "owner_of_lead" })} className={inp}><option value="owner_of_lead">Lead owner</option><option value="agency_owner">Agency owner</option><option value="all_staff">All staff</option></select>
        <input value={a.message} onChange={(e) => set({ message: e.target.value })} className={inp} placeholder="Message" />
      </div>);
    case "set_follow_up": return <input type="number" min={1} value={a.inHours} onChange={(e) => set({ inHours: Number(e.target.value) })} className={inp} aria-label="Hours from now" />;
    case "send_webhook": return <input value={a.url} onChange={(e) => set({ url: e.target.value })} className={inp} placeholder="https://…" />;
    case "send_whatsapp": return (
      <div className="grid grid-cols-[1fr_90px] gap-2">
        <input value={a.template} onChange={(e) => set({ template: e.target.value })} className={inp} placeholder="Approved template name" />
        <input value={a.language} onChange={(e) => set({ language: e.target.value })} className={inp} aria-label="Language code" />
      </div>);
    case "send_email": return (
      <div className="flex flex-col gap-2">
        <input value={a.subject} onChange={(e) => set({ subject: e.target.value })} className={inp} placeholder="Subject" />
        <textarea value={a.body} onChange={(e) => set({ body: e.target.value })} rows={3} className={inp} />
      </div>);
    case "ai_qualify": return <p className="text-[12.5px] text-muted">Lead Qualification Agent writes intent, missing info and next step to the timeline.</p>;
  }
}
