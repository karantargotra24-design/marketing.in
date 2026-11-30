"use client";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { addMemberAction, changePasswordAction, updateAgencyAction } from "./actions";

export function AgencyForm({ brand, footer }: { brand: string; footer: string }) {
  return (
    <ActionForm action={updateAgencyAction} className="grid gap-4">
      <Field label="Brand name (sidebar and reports)"><input name="brand_name" defaultValue={brand} required maxLength={120} className="input" /></Field>
      <Field label="Report footer" hint="Shown at the bottom of every client report."><input name="report_footer" defaultValue={footer} maxLength={300} className="input" placeholder="ScapeMedia · Jammu · +91 …" /></Field>
      <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
    </ActionForm>
  );
}
export function AddMemberModal() {
  return (
    <Modal trigger="Add team member" triggerSize="sm" title="Add team member" description="Members manage all clients, leads, campaigns and automations. Only the owner manages team, integrations and AI prompts.">
      {() => (
        <ActionForm action={addMemberAction} resetOnSuccess className="flex flex-col gap-4">
          <Field label="Full name"><input name="fullName" required className="input" /></Field>
          <Field label="Email"><input name="email" type="email" required className="input" /></Field>
          <Field label="Temporary password"><input name="password" minLength={10} required className="input" autoComplete="off" /></Field>
          <div className="flex justify-end"><SubmitButton>Add member</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function PasswordForm() {
  return (
    <ActionForm action={changePasswordAction} resetOnSuccess className="grid gap-3">
      <Field label="Current password"><input name="current" type="password" required autoComplete="current-password" className="input" /></Field>
      <Field label="New password" hint="12+ characters. Other devices are signed out."><input name="next" type="password" required minLength={12} autoComplete="new-password" className="input" /></Field>
      <Field label="Confirm new password"><input name="confirm" type="password" required autoComplete="new-password" className="input" /></Field>
      <div className="flex justify-end"><SubmitButton>Change password</SubmitButton></div>
    </ActionForm>
  );
}
