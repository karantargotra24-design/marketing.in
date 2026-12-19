"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { Field, cx } from "@/ui/kit";
import { saveWaSettingsAction, sendWaTestAction, setWaModeAction, syncWaTemplatesAction } from "./actions";

export function SettingsForm({ recipients, wabaId, disabled }: { recipients: string[]; wabaId: string | null; disabled?: boolean }) {
  return (
    <ActionForm action={saveWaSettingsAction} className="flex flex-col gap-3">
      <Field label="Test recipients" hint="Your own WhatsApp numbers, one per line (max 5). Add the same numbers in Meta → WhatsApp → API Setup → To.">
        <textarea name="recipients" rows={3} defaultValue={recipients.map((n) => `+${n}`).join("\n")} className="input font-mono text-[13px]" placeholder="+91 98765 43210" disabled={disabled} />
      </Field>
      <Field label="WhatsApp Business Account ID" hint="Meta → WhatsApp → API Setup. Needed to sync templates.">
        <input name="waba_id" defaultValue={wabaId ?? ""} inputMode="numeric" className="input font-mono text-[13px]" placeholder="1234567890" disabled={disabled} />
      </Field>
      <div className="flex justify-end"><SubmitButton size="sm" variant="secondary" disabled={disabled}>Save</SubmitButton></div>
    </ActionForm>
  );
}

export function ModeForm({ mode, unlocked, phrase, disabled }: { mode: "test" | "production"; unlocked: boolean; phrase: string; disabled?: boolean }) {
  if (mode === "production") {
    return (
      <ActionForm action={setWaModeAction}>
        <input type="hidden" name="mode" value="test" />
        <SubmitButton size="sm" variant="secondary" disabled={disabled}>Switch back to test mode</SubmitButton>
      </ActionForm>
    );
  }
  return (
    <ActionForm action={setWaModeAction} className="flex flex-col gap-2">
      <input type="hidden" name="mode" value="production" />
      {!unlocked && <p className="text-[12.5px] text-muted">Locked on the server: production opens only after WHATSAPP_ALLOW_PRODUCTION=1 is set, which happens after your written approval.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="wa-confirm" className="sr-only">Confirmation</label>
        <input id="wa-confirm" name="confirm" placeholder={`Type ${phrase}`} autoComplete="off" className="input h-8 w-56 text-[13px]" disabled={disabled || !unlocked} />
        <SubmitButton size="sm" variant="danger" disabled={disabled || !unlocked}>Enable production</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function TestMessageForm({ recipients, disabled }: { recipients: string[]; disabled?: boolean }) {
  const [kind, setKind] = useState<"template" | "text">("template");
  return (
    <ActionForm action={sendWaTestAction} className="flex flex-col gap-3">
      <input type="hidden" name="kind" value={kind} />
      <div className="flex gap-1">
        {(["template", "text"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={cx("rounded-md px-2.5 py-1 text-[12.5px]", kind === k ? "bg-ink text-surface" : "text-muted hover:bg-surface-2")}>
            {k === "template" ? "hello_world template" : "Free text"}
          </button>
        ))}
      </div>
      <Field label="Send to">
        <select name="to" className="input" disabled={disabled || !recipients.length}>
          {recipients.length ? recipients.map((n) => <option key={n} value={n}>+{n}</option>) : <option value="">Add a test recipient first</option>}
        </select>
      </Field>
      {kind === "text"
        ? <Field label="Message" hint="Free text only reaches a number that messaged the test number in the last 24 hours."><textarea name="text" rows={2} maxLength={1000} className="input" defaultValue="Test message from ScapeMedia OS" /></Field>
        : <p className="text-[12.5px] text-muted">Meta&apos;s pre-approved template. Always works with the test number, no 24-hour window needed.</p>}
      <div className="flex justify-end"><SubmitButton size="sm" disabled={disabled || !recipients.length} pendingText="Sending…">Send test message</SubmitButton></div>
    </ActionForm>
  );
}

export function SyncTemplatesButton({ disabled }: { disabled?: boolean }) {
  return <ActionForm action={syncWaTemplatesAction}><SubmitButton size="sm" variant="secondary" disabled={disabled} pendingText="Syncing…">Sync templates</SubmitButton></ActionForm>;
}
