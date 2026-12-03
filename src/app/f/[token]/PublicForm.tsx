"use client";
import { useActionState } from "react";
import type { FormField } from "@/lib/leadForms";
import { KeepForm, useFormPending } from "@/ui/forms";
import { submitLeadFormAction } from "./actions";

function Submit({ label }: { label: string }) {
  const pending = useFormPending();
  return <button type="submit" disabled={pending} className="mt-2 w-full rounded-lg bg-accent px-4 py-3 text-[15px] font-semibold text-white disabled:opacity-60">{pending ? "Sending…" : label}</button>;
}

export function PublicForm({ token, stamp, fields, button, askWhatsapp, askCall, clientName }: {
  token: string; stamp: string; fields: FormField[]; button: string; askWhatsapp: boolean; askCall: boolean; clientName: string;
}) {
  const [state, run] = useActionState(submitLeadFormAction, null);
  if (state?.ok) return <p role="status" className="rounded-xl bg-good-soft px-4 py-6 text-center text-[15px] font-medium text-good">{state.message}</p>;
  return (
    <KeepForm action={run} className="flex flex-col gap-3.5">
      <input type="hidden" name="token" value={token} /><input type="hidden" name="t" value={stamp} />
      <div aria-hidden="true" className="absolute left-[-10000px] h-px w-px overflow-hidden"><label>Company website<input name="company_website" tabIndex={-1} autoComplete="off" /></label></div>
      {fields.map((f) => {
        const id = `f_${f.key}`;
        const common = { id, name: f.key, required: f.required, className: "input text-[15px]" };
        return f.type === "checkbox" ? (
          <label key={f.key} className="flex items-center gap-2 text-[14px]"><input type="checkbox" name={f.key} className="size-4 accent-[var(--accent)]" />{f.label}{f.required && " *"}</label>
        ) : (
          <label key={f.key} htmlFor={id} className="flex flex-col gap-1 text-[13.5px] font-medium">
            <span>{f.label}{f.required && <span className="text-bad"> *</span>}</span>
            {f.type === "textarea" ? <textarea {...common} rows={3} maxLength={2000} />
              : f.type === "select" ? <select {...common} defaultValue=""><option value="" disabled>Choose…</option>{f.options?.map((o) => <option key={o} value={o}>{o}</option>)}</select>
              : <input {...common} type={f.type === "tel" ? "tel" : f.type === "email" ? "email" : f.type === "number" ? "text" : "text"} inputMode={f.type === "tel" ? "tel" : f.type === "number" ? "numeric" : undefined}
                  autoComplete={f.key === "name" ? "name" : f.key === "phone" ? "tel" : f.key === "email" ? "email" : f.key === "city" ? "address-level2" : "off"} maxLength={300} />}
          </label>
        );
      })}
      {askWhatsapp && <label className="flex items-start gap-2 text-[13px] text-muted"><input type="checkbox" name="whatsapp_consent" className="mt-0.5 size-4 accent-[var(--accent)]" />I agree to receive updates from {clientName} on WhatsApp. I can reply STOP anytime.</label>}
      {askCall && <label className="flex items-start gap-2 text-[13px] text-muted"><input type="checkbox" name="call_consent" className="mt-0.5 size-4 accent-[var(--accent)]" />I agree to receive calls from {clientName} about my enquiry.</label>}
      {state?.error && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-[13.5px] text-bad">{state.error}</p>}
      <Submit label={button} />
      <p className="text-center text-[12px] text-faint">Your details are shared only with {clientName} to respond to your enquiry.</p>
    </KeepForm>
  );
}
