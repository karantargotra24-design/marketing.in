"use client";
import { useActionState } from "react";
import { signInAdmin, signInClient } from "./actions";
import { KeepForm, SubmitButton } from "@/ui/forms";

export function LoginForm({ portal, next, disabled }: { portal: "admin" | "client"; next?: string; disabled?: boolean }) {
  const [state, action] = useActionState(portal === "admin" ? signInAdmin : signInClient, null);
  return (
    <KeepForm action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">Email
        <input name="email" type="email" required autoComplete="email" className="input" />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px] font-medium">Password
        <input name="password" type="password" required minLength={8} autoComplete="current-password" className="input" />
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{state.error}</p>}
      <SubmitButton disabled={disabled} pendingText="Signing in…" className="mt-1 h-11 w-full">Sign in</SubmitButton>
    </KeepForm>
  );
}
