"use client";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { addMemberAction, backupNowAction, changePasswordAction, resetUserPasswordAction, updateAgencyAction } from "./actions";

export function AgencyForm({ brand, footer }: { brand: string; footer: string }) {
  return (
    <ActionForm action={updateAgencyAction} className="grid gap-4">
      <Field label="Brand name (sidebar and reports)"><input name="brand_name" defaultValue={brand} required maxLength={120} className="input" /></Field>
      <Field label="Report footer" hint="Shown at the bottom of every client report."><input name="report_footer" defaultValue={footer} maxLength={300} className="input" placeholder="ScapeMedia · Jammu · +91 …" /></Field>
      <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
    </ActionForm>
  );
}
export function AddMemberModal({ canAddAdmin }: { canAddAdmin: boolean }) {
  return (
    <Modal trigger="Add team login" triggerSize="sm" title="Add team login" description="Agency Team Members work on all clients, leads, campaigns and automations. Agency Admins can also manage the team and agency settings. Billing, integrations and AI setup stay with the Super Admin.">
      {() => (
        <ActionForm action={addMemberAction} resetOnSuccess className="flex flex-col gap-4">
          <Field label="Full name"><input name="fullName" required className="input" /></Field>
          <Field label="Email"><input name="email" type="email" required className="input" /></Field>
          <Field label="Role"><select name="role" className="input" defaultValue="member">
            <option value="member">Agency Team Member</option>{canAddAdmin && <option value="admin">Agency Admin</option>}</select></Field>
          <Field label="Temporary password" hint="12+ characters. They must replace it at first sign-in."><input name="password" minLength={12} required className="input" autoComplete="off" /></Field>
          <div className="flex justify-end"><SubmitButton>Add login</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function ResetPasswordModal({ id, name }: { id: string; name: string }) {
  return (
    <Modal trigger="Reset password" triggerSize="sm" triggerVariant="ghost" title={`Reset password · ${name}`} description="Sets a temporary password, signs them out everywhere and makes them choose a new one at next sign-in.">
      {() => (
        <ActionForm action={resetUserPasswordAction} resetOnSuccess className="flex flex-col gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Temporary password" hint="12+ characters. Share it privately."><input name="password" minLength={12} required className="input" autoComplete="off" /></Field>
          <div className="flex justify-end"><SubmitButton>Set temporary password</SubmitButton></div>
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

export function BackupNowButton() {
  return <ActionForm action={backupNowAction}><SubmitButton size="sm" variant="secondary" pendingText="Backing up…">Back up now</SubmitButton></ActionForm>;
}
