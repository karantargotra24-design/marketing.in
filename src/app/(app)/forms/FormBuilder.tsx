"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { DEFAULT_FIELDS, FIELD_TYPES, STANDARD_KEYS, slugKey, type FieldType, type FormField } from "@/lib/leadForms";
import { saveLeadFormAction } from "./actions";

export type FormRow = { id: string; client_id: string; name: string; headline: string | null; intro: string | null; button_label: string; thank_you: string | null;
  source: string; ask_whatsapp_consent: boolean; ask_call_consent: boolean; fields: FormField[] };

const QUICK: FormField[] = [
  { key: "city", label: "City", type: "text", required: false },
  { key: "interest", label: "What are you interested in?", type: "text", required: false },
  { key: "budget", label: "Budget (₹)", type: "number", required: false },
];
const SOURCES: [string, string][] = [["website", "Website"], ["meta_ads", "Meta ads"], ["google_ads", "Google ads"], ["instagram", "Instagram"], ["whatsapp", "WhatsApp"], ["referral", "Referral"], ["marketplace", "Marketplace"], ["walk_in", "Walk-in"], ["other", "Other"]];

/** Create/edit a hosted lead form. Standard keys (name, phone, email, city, interest, budget) fill the lead; others become answers or custom fields. */
export function FormModal({ clients, form }: { clients: { id: string; name: string }[]; form?: FormRow }) {
  const [fields, setFields] = useState<FormField[]>(form?.fields ?? DEFAULT_FIELDS);
  const set = (i: number, patch: Partial<FormField>) => setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, d: -1 | 1) => setFields((fs) => { const n = [...fs]; const j = i + d; if (j < 0 || j >= n.length) return fs; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const uniqueKey = (base: string) => { let k = base, n = 2; while (fields.some((f) => f.key === k)) k = `${base}_${n++}`; return k; };
  const fixed = (k: string) => k === "name" || k === "phone" || k === "email";

  return (
    <Modal wide trigger={form ? "Edit" : <><Plus className="size-4" />New form</>} triggerVariant={form ? "ghost" : "primary"} triggerSize={form ? "sm" : "md"}
      title={form ? `Edit “${form.name}”` : "New lead form"} description="A hosted page your client can link from ads, bio links and their website. Leads land in the CRM like any other.">
      {(close) => (
        <ActionForm action={saveLeadFormAction} onSuccess={close} className="grid gap-3.5 sm:grid-cols-2">
          {form && <input type="hidden" name="id" value={form.id} />}
          <input type="hidden" name="fields" value={JSON.stringify(fields)} />
          <Field label="Client"><select name="clientId" defaultValue={form?.client_id ?? ""} required className="input"><option value="">Choose…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Form name (internal)"><input name="name" required maxLength={120} defaultValue={form?.name} placeholder="Creta test drive – Dec" className="input" /></Field>
          <Field label="Headline" className="sm:col-span-2"><input name="headline" maxLength={160} defaultValue={form?.headline ?? ""} placeholder="Book your Creta test drive in Jammu" className="input" /></Field>
          <Field label="Intro text" className="sm:col-span-2"><textarea name="intro" rows={2} maxLength={1500} defaultValue={form?.intro ?? ""} placeholder="Free home test drive within 24 hours. Exchange offers available." className="input" /></Field>
          <Field label="Lead source"><select name="source" defaultValue={form?.source ?? "website"} className="input">{SOURCES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Button text"><input name="buttonLabel" maxLength={40} defaultValue={form?.button_label ?? "Submit"} className="input" /></Field>
          <Field label="Thank-you message" className="sm:col-span-2"><input name="thankYou" maxLength={500} defaultValue={form?.thank_you ?? ""} placeholder="Thanks! Our team will call you within 30 minutes." className="input" /></Field>
          <div className="flex flex-wrap gap-4 text-[13px] sm:col-span-2">
            <label className="flex items-center gap-2"><input type="checkbox" name="askWhatsappConsent" defaultChecked={form?.ask_whatsapp_consent} className="accent-[var(--accent)]" />Ask for WhatsApp consent (unticked by default)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="askCallConsent" defaultChecked={form?.ask_call_consent} className="accent-[var(--accent)]" />Ask for call consent</label>
          </div>
          <div className="sm:col-span-2">
            <p className="mb-2 text-[13px] font-medium">Fields</p>
            <ul className="flex flex-col gap-2">
              {fields.map((f, i) => (
                <li key={f.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border border-line p-2.5 sm:grid-cols-[1.4fr_1fr_auto_auto]">
                  <input aria-label="Question" value={f.label} maxLength={80} onChange={(e) => set(i, { label: e.target.value })} className="input"
                    onBlur={() => { if (/^question(_\d+)?$/.test(f.key) && f.label !== "New question") set(i, { key: uniqueKey(slugKey(f.label)) }); }} />
                  <select aria-label="Type" value={f.type} disabled={fixed(f.key)} onChange={(e) => set(i, { type: e.target.value as FieldType })} className="input">
                    {Object.entries(FIELD_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <label className="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" checked={f.required} disabled={f.key === "name"} onChange={(e) => set(i, { required: e.target.checked })} />Required</label>
                  <span className="flex items-center gap-1">
                    <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="rounded p-1 hover:bg-surface-2"><ArrowUp className="size-3.5" /></button>
                    <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="rounded p-1 hover:bg-surface-2"><ArrowDown className="size-3.5" /></button>
                    {f.key !== "name" && <button type="button" aria-label="Remove" onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))} className="rounded p-1 text-muted hover:bg-surface-2 hover:text-bad"><Trash2 className="size-3.5" /></button>}
                  </span>
                  {f.type === "select" && <input aria-label="Options" className="input sm:col-span-4" placeholder="Options, separated by commas: Creta, Venue, Verna" defaultValue={(f.options ?? []).join(", ")}
                    onBlur={(e) => set(i, { options: e.target.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20) })} />}
                  {!(STANDARD_KEYS as readonly string[]).includes(f.key) && <span className="text-[11.5px] text-faint sm:col-span-4">Saved as “{f.key}”: fills a client custom field with the same key or label, otherwise kept as a form answer on the lead.</span>}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2 text-[12.5px]">
              <button type="button" disabled={fields.length >= 20} onClick={() => setFields((fs) => [...fs, { key: uniqueKey("question"), label: "New question", type: "text", required: false }])} className="rounded-md border border-line px-2 py-1 hover:bg-surface-2"><Plus className="mr-1 inline size-3" />Question</button>
              {QUICK.filter((q) => !fields.some((f) => f.key === q.key)).map((q) => <button key={q.key} type="button" disabled={fields.length >= 20} onClick={() => setFields((fs) => [...fs, q])} className="rounded-md border border-line px-2 py-1 hover:bg-surface-2">+ {q.label}</button>)}
            </div>
          </div>
          <div className="flex justify-end sm:col-span-2"><SubmitButton>{form ? "Save" : "Create form"}</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

