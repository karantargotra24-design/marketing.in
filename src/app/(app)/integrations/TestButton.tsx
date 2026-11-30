"use client";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { sendTestWebhookAction, testIntegrationAction } from "./actions";

export function TestButton({ id, disabled }: { id: string; disabled?: boolean }) {
  return <ActionForm action={testIntegrationAction}><input type="hidden" name="id" value={id} /><SubmitButton size="sm" variant="secondary" disabled={disabled} pendingText="Testing…">Test connection</SubmitButton></ActionForm>;
}

/** Owner-only: sends one signed sample payload (no real lead data) to check outbound webhook delivery. */
export function TestWebhookForm() {
  return (
    <ActionForm action={sendTestWebhookAction} className="w-full">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="wh-url" className="sr-only">Webhook URL</label>
        <input id="wh-url" name="url" type="url" required placeholder="https://hooks.zapier.com/…" className="input min-w-0 flex-1" autoComplete="off" />
        <SubmitButton size="sm" variant="secondary" pendingText="Sending…">Send test webhook</SubmitButton>
      </div>
    </ActionForm>
  );
}
