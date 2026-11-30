"use client";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { createInvoiceAction, createPlanAction, createSubscriptionAction } from "./actions";
type Opt = { id: string; name: string };

export function PlanModal() {
  return (
    <Modal trigger="New plan" triggerSize="sm" title="Retainer plan" description="Creates the plan in Razorpay when connected.">
      {() => (
        <ActionForm action={createPlanAction} resetOnSuccess className="grid gap-3">
          <Field label="Name"><input name="name" required className="input" placeholder="Growth retainer – Meta + Google" /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Amount (₹, incl. GST)"><input name="amount" type="number" min={1} step="1" required className="input" /></Field>
            <Field label="Billing period"><select name="period" className="input"><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select></Field></div>
          <div className="flex justify-end"><SubmitButton>Save plan</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}
export function SubscriptionModal({ clients, plans }: { clients: Opt[]; plans: Opt[] }) {
  return (
    <Modal trigger="New subscription" triggerSize="sm" title="Subscribe a client" description="Razorpay emails/texts the client an authorisation link for recurring payments.">
      {() => (
        <ActionForm action={createSubscriptionAction} className="grid gap-3">
          <Field label="Client"><select name="clientId" className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Plan"><select name="planId" className="input">{plans.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Duration (months)"><input name="months" type="number" min={1} max={120} defaultValue={12} className="input" /></Field>
          <div className="flex justify-end"><SubmitButton>Create subscription</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}
export function InvoiceModal({ clients }: { clients: Opt[] }) {
  return (
    <Modal trigger="New invoice" triggerSize="sm" triggerVariant="primary" title="One-time invoice" description="Creates a Razorpay payment link (UPI, cards, netbanking) when connected.">
      {() => (
        <ActionForm action={createInvoiceAction} className="grid gap-3">
          <Field label="Client"><select name="clientId" className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Description"><input name="description" required maxLength={300} className="input" placeholder="December ad management fee" /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Amount (₹)"><input name="amount" type="number" min={1} required className="input" /></Field>
            <Field label="Due date"><input name="dueDate" type="date" className="input" /></Field></div>
          <div className="flex justify-end"><SubmitButton>Create invoice</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}
