"use client";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { Plus } from "lucide-react";
import { addClientLoginAction, addCustomFieldAction, createClientAction, saveAdAccountsAction, syncAdsNowAction, subscribeMetaPageAction, updateClientAction } from "./actions";
import type { Client } from "@/db/crm";

export function NewClientModal({ defaultOpen }: { defaultOpen?: boolean }) {
  return (
    <Modal trigger={<><Plus className="size-4" />Add client</>} title="New client workspace" description="Creates a pipeline, lead webhook and reporting space for this business." defaultOpen={defaultOpen}>
      {() => (
        <ActionForm action={createClientAction} className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name" className="sm:col-span-2"><input name="name" required maxLength={120} className="input" placeholder="e.g. Jammu Motors" /></Field>
          <Field label="Industry"><input name="industry" maxLength={80} className="input" placeholder="Car dealership" /></Field>
          <Field label="City"><input name="city" maxLength={80} className="input" placeholder="Jammu" /></Field>
          <Field label="Phone"><input name="phone" maxLength={30} className="input" /></Field>
          <Field label="Monthly ad budget (₹)"><input name="monthly_budget" type="number" min={0} step="1" className="input" /></Field>
          <Field label="Website" className="sm:col-span-2"><input name="website" type="url" maxLength={300} className="input" placeholder="https://" /></Field>
          <Field label="Sales pipeline" className="sm:col-span-2" hint="Auto picks the dealership pipeline (enquiry → test drive → booked) for automotive businesses.">
            <select name="pipeline_template" className="input" defaultValue="auto">
              <option value="auto">Auto-detect from industry</option><option value="general">General sales</option>
              <option value="automotive">Car dealership</option><option value="real_estate">Real estate</option><option value="services">Services / clinic</option>
            </select>
          </Field>
          <div className="flex justify-end sm:col-span-2"><SubmitButton pendingText="Creating…">Create workspace</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function CustomFieldForm({ clientId }: { clientId: string }) {
  return (
    <ActionForm action={addCustomFieldAction} resetOnSuccess className="grid gap-3 sm:grid-cols-[1fr_140px_1fr_auto] sm:items-end">
      <input type="hidden" name="id" value={clientId} />
      <Field label="Field label"><input name="label" required maxLength={60} className="input" placeholder="Car model" /></Field>
      <Field label="Type"><select name="type" className="input"><option value="text">Text</option><option value="number">Number</option><option value="select">Dropdown</option><option value="date">Date</option></select></Field>
      <Field label="Options (dropdown)"><input name="options" maxLength={500} className="input" placeholder="Creta, Venue, i20" /></Field>
      <SubmitButton variant="secondary">Add field</SubmitButton>
    </ActionForm>
  );
}

export function ClientLoginModal({ clientId }: { clientId: string }) {
  return (
    <Modal trigger="Add client login" triggerVariant="secondary" triggerSize="sm" title="Client portal login" description="The client sees only this workspace: KPIs, leads summary, reports and content approvals.">
      {() => (
        <ActionForm action={addClientLoginAction} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={clientId} />
          <Field label="Full name"><input name="fullName" required className="input" /></Field>
          <Field label="Email"><input name="email" type="email" required className="input" /></Field>
          <Field label="Access"><select name="clientRole" className="input" defaultValue="admin">
            <option value="admin">Client Admin: approvals and billing</option><option value="member">Client Team Member: view only</option></select></Field>
          <Field label="Temporary password" hint="12+ characters. Share it privately; they set their own password at first sign-in."><input name="password" type="text" minLength={12} required className="input" autoComplete="off" /></Field>
          <div className="flex justify-end"><SubmitButton>Create login</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}


export function ClientEditForm({ c }: { c: Client }) {
  return (
    <ActionForm action={updateClientAction} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="id" value={c.id} />
      <Field label="Business name"><input name="name" required defaultValue={c.name} className="input" /></Field>
      <Field label="Status"><select name="status" defaultValue={c.status} className="input"><option value="active">Active</option><option value="paused">Paused</option><option value="archived">Archived</option></select></Field>
      <Field label="Industry"><input name="industry" defaultValue={c.industry ?? ""} className="input" /></Field>
      <Field label="City"><input name="city" defaultValue={c.city ?? ""} className="input" /></Field>
      <Field label="Phone"><input name="phone" defaultValue={c.phone ?? ""} className="input" /></Field>
      <Field label="Monthly ad budget (₹)"><input name="monthly_budget" type="number" min={0} defaultValue={c.monthly_budget ?? ""} className="input" /></Field>
      <Field label="Website" className="sm:col-span-2"><input name="website" type="url" defaultValue={c.website ?? ""} className="input" /></Field>
      <Field label="Notes (shared with AI agents as context)" className="sm:col-span-2"><textarea name="notes" rows={3} maxLength={4000} defaultValue={c.notes ?? ""} className="input" placeholder="Offers, USPs, service area, sales team timings…" /></Field>
      <div className="flex justify-end sm:col-span-2"><SubmitButton>Save changes</SubmitButton></div>
    </ActionForm>
  );
}

export function AdAccountsForm({ c }: { c: { id: string; meta_ad_account_id: string | null; google_ads_customer_id: string | null; meta_page_id: string | null; ga4_property_id: string | null; portal_requires_subscription: boolean } }) {
  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={saveAdAccountsAction} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={c.id} />
        <Field label="Meta ad account ID"><input name="meta_ad_account_id" defaultValue={c.meta_ad_account_id ?? ""} placeholder="act_1234567890" className="input" /></Field>
        <Field label="Google Ads customer ID"><input name="google_ads_customer_id" defaultValue={c.google_ads_customer_id ?? ""} placeholder="123-456-7890" className="input" /></Field>
        <Field label="Facebook Page ID (Lead Ads)" hint="Leads from this Page's instant forms arrive in this client"><input name="meta_page_id" defaultValue={c.meta_page_id ?? ""} placeholder="102345678901234" inputMode="numeric" className="input" /></Field>
        <Field label="GA4 property ID" hint="Website traffic in this client's reports"><input name="ga4_property_id" defaultValue={c.ga4_property_id ?? ""} placeholder="312345678" inputMode="numeric" className="input" /></Field>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="portal_requires_subscription" defaultChecked={c.portal_requires_subscription} className="accent-[var(--accent)]" />Portal needs an active subscription</label>
        <div className="flex justify-end"><SubmitButton size="sm" variant="secondary">Save</SubmitButton></div>
      </ActionForm>
      <ActionForm action={syncAdsNowAction}><input type="hidden" name="id" value={c.id} /><SubmitButton size="sm" pendingText="Syncing…">Sync ads now (30 days)</SubmitButton></ActionForm>
      {c.meta_page_id && <ActionForm action={subscribeMetaPageAction}><input type="hidden" name="id" value={c.id} /><SubmitButton size="sm" variant="secondary" pendingText="Connecting…">Subscribe Page to lead webhook</SubmitButton></ActionForm>}
    </div>
  );
}
