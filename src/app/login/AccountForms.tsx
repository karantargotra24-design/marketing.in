"use client";
import { useActionState } from "react";
import { KeepForm, SubmitButton } from "@/ui/forms";
import { FormMessage } from "@/ui/AuthShell";
import { changePasswordAction, forgotPasswordAction, resetPasswordAction, setupOwnerAction } from "./accountActions";

const Field = ({ label, ...p }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <label className="flex flex-col gap-1.5 text-[13px] font-medium">{label}<input className="input" {...p} /></label>
);

export function SetupForm() {
  const [state, action] = useActionState(setupOwnerAction, null);
  return (
    <KeepForm action={action} className="flex flex-col gap-4">
      <Field label="Setup key" name="setupToken" type="password" required autoComplete="off" />
      <Field label="Agency name" name="agencyName" required defaultValue="ScapeMedia" maxLength={120} />
      <Field label="Your name" name="fullName" required autoComplete="name" maxLength={120} />
      <Field label="Email" name="email" type="email" required autoComplete="email" />
      <Field label="Password" name="password" type="password" required minLength={12} autoComplete="new-password" />
      <Field label="Confirm password" name="confirm" type="password" required minLength={12} autoComplete="new-password" />
      <FormMessage state={state} />
      <SubmitButton pendingText="Creating…" className="mt-1 h-10 w-full">Create Super Admin</SubmitButton>
    </KeepForm>
  );
}

export function ChangePasswordForm({ forced }: { forced?: boolean }) {
  const [state, action] = useActionState(changePasswordAction, null);
  return (
    <KeepForm action={action} className="flex flex-col gap-4">
      {forced && <input type="hidden" name="forced" value="1" />}
      <Field label={forced ? "Temporary password" : "Current password"} name="current" type="password" required autoComplete="current-password" />
      <Field label="New password" name="next" type="password" required minLength={12} autoComplete="new-password" />
      <Field label="Confirm new password" name="confirm" type="password" required minLength={12} autoComplete="new-password" />
      <FormMessage state={state} />
      <SubmitButton pendingText="Saving…" className="mt-1 h-10 w-full">{forced ? "Set password and continue" : "Change password"}</SubmitButton>
    </KeepForm>
  );
}

export function ForgotForm() {
  const [state, action] = useActionState(forgotPasswordAction, null);
  return (
    <KeepForm action={action} className="flex flex-col gap-4">
      <Field label="Email" name="email" type="email" required autoComplete="email" />
      <FormMessage state={state} />
      <SubmitButton pendingText="Sending…" className="mt-1 h-10 w-full">Send reset link</SubmitButton>
    </KeepForm>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, null);
  return (
    <KeepForm action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <Field label="New password" name="next" type="password" required minLength={12} autoComplete="new-password" />
      <Field label="Confirm new password" name="confirm" type="password" required minLength={12} autoComplete="new-password" />
      <FormMessage state={state} />
      <SubmitButton pendingText="Saving…" className="mt-1 h-10 w-full">Set new password</SubmitButton>
    </KeepForm>
  );
}
