"use client";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { testIntegrationAction } from "./actions";
export function TestButton({ id, disabled }: { id: string; disabled?: boolean }) {
  return <ActionForm action={testIntegrationAction}><input type="hidden" name="id" value={id} /><SubmitButton size="sm" variant="secondary" disabled={disabled} pendingText="Testing…">Test connection</SubmitButton></ActionForm>;
}
