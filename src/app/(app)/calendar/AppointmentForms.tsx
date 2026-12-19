"use client";
import { CalendarPlus } from "lucide-react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { APPOINTMENT_KINDS } from "@/lib/appointments";
import { createAppointmentAction } from "./actions";

/** Book an appointment. With leadId the client comes from the lead; otherwise pick a client (and optionally a lead). */
export function AppointmentModal({ clients, leads, staff, me, leadId, leadName, defaultKind = "meeting", trigger = "Book appointment", triggerVariant = "primary" }: {
  clients?: { id: string; name: string }[]; leads?: { id: string; name: string; client: string }[]; staff: { id: string; name: string }[]; me: string;
  leadId?: string; leadName?: string; defaultKind?: keyof typeof APPOINTMENT_KINDS; trigger?: string; triggerVariant?: "primary" | "secondary";
}) {
  return (
    <Modal trigger={<><CalendarPlus className="size-4" />{trigger}</>} triggerVariant={triggerVariant} title="Book an appointment"
      description={leadName ? `For ${leadName}. Times are India time (IST).` : "Times are India time (IST)."}>
      {(close) => (
        <ActionForm action={createAppointmentAction} onSuccess={close} className="grid gap-3.5 sm:grid-cols-2">
          {leadId && <input type="hidden" name="leadId" value={leadId} />}
          {!leadId && clients && (
            <Field label="Client"><select name="clientId" required className="input"><option value="">Choose…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          )}
          {!leadId && leads && (
            <Field label="Lead (optional)"><select name="leadId" className="input"><option value="">No lead</option>{leads.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.client}</option>)}</select></Field>
          )}
          <Field label="Type"><select name="kind" defaultValue={defaultKind} className="input">{Object.entries(APPOINTMENT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Title"><input name="title" required maxLength={200} placeholder="Creta SX test drive" className="input" /></Field>
          <Field label="Date and time (IST)"><input name="startsAt" type="datetime-local" required className="input" /></Field>
          <Field label="Duration (minutes)"><input name="durationMin" type="number" min={5} max={600} step={5} defaultValue={30} className="input" /></Field>
          <Field label="Assigned to"><select name="assigneeId" defaultValue={me} className="input">{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="Location"><input name="location" maxLength={300} placeholder="Showroom, Gandhi Nagar" className="input" /></Field>
          <Field label="Notes" className="sm:col-span-2"><textarea name="notes" rows={2} maxLength={2000} className="input" placeholder="Wants white colour; bring exchange car papers" /></Field>
          <div className="flex justify-end sm:col-span-2"><SubmitButton>Book</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}
