"use client";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { sendTestWebhookAction, testIntegrationAction } from "./actions";

export function TestButton({ id, disabled }: { id: string; disabled?: boolean }) {
  return <ActionForm action={testIntegrationAction}><input type="hidden" name="id" value={id} /><SubmitButton size="sm" variant="secondary" disabled={disabled} pendingText="Testing…">Test connection</SubmitButton></ActionForm>;
}

/** Owner-only: sends one signed sample payload (no real lead data). Empty URL = built-in receiver that verifies the signature. */
export function TestWebhookForm({ disabled }: { disabled?: boolean }) {
  return (
    <ActionForm action={sendTestWebhookAction} className="w-full">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="wh-url" className="sr-only">Webhook URL</label>
        <input id="wh-url" name="url" type="url" placeholder="Empty = built-in signature check, or https://your-receiver" className="input min-w-0 flex-1" autoComplete="off" disabled={disabled} />
        <SubmitButton size="sm" variant="secondary" pendingText="Sending…" disabled={disabled}>Send test webhook</SubmitButton>
      </div>
    </ActionForm>
  );
}
