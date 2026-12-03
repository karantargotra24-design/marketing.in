"use client";

import { useState } from "react";
import { Plus, Upload } from "lucide-react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field, SOURCE_LABELS } from "@/ui/kit";
import { createLeadAction, importLeadsAction } from "./actions";

type Opt = { id: string; name: string };
const SOURCE_OPTS = Object.entries(SOURCE_LABELS);

export function NewLeadModal({ clients, staff, defaultClient, defaultOpen }: { clients: Opt[]; staff: Opt[]; defaultClient?: string; defaultOpen?: boolean }) {
  return (
    <Modal trigger={<><Plus className="size-4" />Add lead</>} title="New lead" description="Score, owner and automations are applied as soon as it's saved." defaultOpen={defaultOpen} wide>
      {() => clients.length === 0 ? <p className="text-[13px] text-muted">Add a client first: leads always belong to a client workspace.</p> : (
        <ActionForm action={createLeadAction} className="grid gap-4 sm:grid-cols-2">
          <Field label="Client"><select name="clientId" required defaultValue={defaultClient ?? clients[0]?.id} className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Source"><select name="source" className="input" defaultValue="phone_call">{SOURCE_OPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Name"><input name="name" required maxLength={120} className="input" /></Field>
          <Field label="Phone"><input name="phone" inputMode="tel" maxLength={30} className="input" placeholder="98765 43210" /></Field>
          <Field label="Email"><input name="email" type="email" maxLength={254} className="input" /></Field>
          <Field label="City"><input name="city" maxLength={80} className="input" /></Field>
          <Field label="Interested in"><input name="interest" maxLength={200} className="input" placeholder="Product, model or service" /></Field>
          <Field label="Budget (₹)"><input name="budget" type="number" min={0} className="input" /></Field>
          <Field label="Owner"><select name="ownerId" className="input" defaultValue=""><option value="">Unassigned (automations may assign)</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="Tags" hint="Comma separated"><input name="tags" maxLength={300} className="input" placeholder="vip, exchange" /></Field>
          <div className="flex justify-end sm:col-span-2"><SubmitButton pendingText="Saving…">Save lead</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function ImportLeadsModal({ clients, defaultClient }: { clients: Opt[]; defaultClient?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Modal trigger={<><Upload className="size-4" />Import</>} triggerVariant="secondary" title="Import leads from CSV" description="Works with Meta lead-form exports and most CRM exports. Max 2,000 rows / 2 MB.">
      {() => (
        <ActionForm action={importLeadsAction} onSuccess={() => setDone(true)} className="flex flex-col gap-4">
          <Field label="Client"><select name="clientId" required defaultValue={defaultClient ?? clients[0]?.id} className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Default source (when the file has no Source column)"><select name="defaultSource" className="input" defaultValue="other">{SOURCE_OPTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="CSV file" hint="Recognised columns: name/full name, phone/mobile, email, city, source, interest/product/model, budget. Custom field columns match by label.">
            <input name="file" type="file" accept=".csv,text/csv" required className="text-[13px]" />
          </Field>
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-[12.5px] text-muted">Imported leads are scored but do not trigger automations, so old contacts are never messaged by accident.</p>
          <div className="flex justify-end"><SubmitButton pendingText="Importing…">{done ? "Import another" : "Import"}</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}
