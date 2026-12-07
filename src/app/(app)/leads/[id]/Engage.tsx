"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/ui/forms";
import { Badge, Field, cx } from "@/ui/kit";
import { sendEmailAction, sendWhatsAppAction, setConsentAction, startAiCallAction } from "../actions";

export type Msg = { id: string; channel: string; direction: string; kind: string; template: string | null; body: string | null; status: string; error: string | null; created_at: string };
type Consent = { whatsapp_opt_in: boolean; whatsapp_opt_in_source: string | null; whatsapp_opted_out_at: string | null; last_inbound_whatsapp_at: string | null; email_opted_out_at: string | null; call_consent: boolean };

const TONE: Record<string, "good" | "info" | "bad" | "neutral" | "warn"> = { delivered: "good", read: "good", received: "info", sent: "info", failed: "bad", bounced: "bad", complained: "bad", skipped: "warn", queued: "neutral" };

export function Engage({ leadId, consent, messages, waReady, emailReady, voiceReady, agents, hasEmail, windowOpen }: {
  windowOpen: boolean; leadId: string; consent: Consent; messages: Msg[]; waReady: boolean; emailReady: boolean; voiceReady: boolean; agents: { id: string; name: string; status: string }[]; hasEmail: boolean;
}) {
  const [tab, setTab] = useState<"whatsapp" | "email" | "call" | "consent">("whatsapp");
  const [waKind, setWaKind] = useState<"template" | "text">(windowOpen ? "text" : "template");
  return (
    <div>
      <div className="flex gap-1 border-b border-line px-4 pt-2">
        {(["whatsapp", "email", "call", "consent"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={cx("-mb-px border-b-2 px-2.5 pb-2 text-[13px]", tab === t ? "border-ink font-medium" : "border-transparent text-muted")}>{{ whatsapp: "WhatsApp", email: "Email", call: "AI call", consent: "Consent" }[t]}</button>
        ))}
      </div>
      <div className="p-4">
        {tab === "whatsapp" && (
          <ActionForm action={sendWhatsAppAction} resetOnSuccess className="flex flex-col gap-2.5">
            <input type="hidden" name="id" value={leadId} /><input type="hidden" name="kind" value={waKind} />
            {!waReady && <p className="rounded-lg bg-warn-soft px-3 py-2 text-[12.5px]">Requires WhatsApp Cloud API credentials. Attempts are logged as skipped.</p>}
            <p className="text-[12.5px] text-muted">
              {consent.whatsapp_opted_out_at ? "Contact opted out (STOP). Sending is blocked." : windowOpen ? "24-hour window open: free text allowed." : "No reply in the last 24h: only approved templates, and only with opt-in."}
              {" "}Opt-in: <strong>{consent.whatsapp_opt_in ? "yes" : "no"}</strong>
            </p>
            <div className="flex gap-1">{(["template", "text"] as const).map((k) => <button key={k} type="button" onClick={() => setWaKind(k)} className={cx("rounded-md px-2.5 py-1 text-[12.5px]", waKind === k ? "bg-ink text-surface" : "text-muted hover:bg-surface-2")}>{k === "template" ? "Template" : "Free text"}</button>)}</div>
            {waKind === "template" ? (
              <div className="grid grid-cols-[1fr_80px] gap-2"><input name="template" placeholder="approved_template_name" className="input" /><input name="language" defaultValue="en" aria-label="Language" className="input" /></div>
            ) : <textarea name="text" rows={3} maxLength={4096} className="input" placeholder="Reply to the customer…" />}
            <div className="flex justify-end"><SubmitButton size="sm">Send WhatsApp</SubmitButton></div>
          </ActionForm>
        )}
        {tab === "email" && (
          <ActionForm action={sendEmailAction} resetOnSuccess className="flex flex-col gap-2.5">
            <input type="hidden" name="id" value={leadId} />
            {!emailReady && <p className="rounded-lg bg-warn-soft px-3 py-2 text-[12.5px]">Requires email (SMTP) credentials. Attempts are logged as skipped.</p>}
            {!hasEmail && <p className="text-[12.5px] text-muted">This lead has no email address.</p>}
            {consent.email_opted_out_at && <p className="text-[12.5px] text-bad">Unsubscribed from email.</p>}
            <input name="subject" maxLength={200} placeholder="Subject" className="input" />
            <textarea name="body" rows={4} maxLength={4000} className="input" placeholder="Hi {{name}}, …" />
            <p className="text-[12px] text-faint">An unsubscribe link is added automatically.</p>
            <div className="flex justify-end"><SubmitButton size="sm">Send email</SubmitButton></div>
          </ActionForm>
        )}
        {tab === "call" && (
          <ActionForm action={startAiCallAction} className="flex flex-col gap-2.5">
            <input type="hidden" name="id" value={leadId} />
            {!voiceReady && <p className="rounded-lg bg-warn-soft px-3 py-2 text-[12.5px]">Requires an ElevenLabs Agents account with a Twilio/SIP number (paid). Nothing dials until connected.</p>}
            <p className="text-[12.5px] text-muted">Calls need recorded consent ({consent.call_consent ? "yes" : "no"}), an approved (Ready) voice agent and calling hours. A human follow-up task is created after every AI call.</p>
            <select name="voiceAgentId" className="input">{agents.length ? agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.status}</option>) : <option value="">No voice agents for this client</option>}</select>
            <div className="flex justify-end"><SubmitButton size="sm" disabled={!voiceReady || !agents.length}>Start AI call</SubmitButton></div>
          </ActionForm>
        )}
        {tab === "consent" && (
          <ActionForm action={setConsentAction} className="flex flex-col gap-2.5">
            <input type="hidden" name="id" value={leadId} />
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="whatsapp_opt_in" defaultChecked={consent.whatsapp_opt_in} className="accent-[var(--accent)]" />WhatsApp opt-in for business-initiated messages</label>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="call_consent" defaultChecked={consent.call_consent} className="accent-[var(--accent)]" />Consent to be called (incl. AI voice agent)</label>
            <Field label="Source of consent (required when granting)"><input name="source" maxLength={120} className="input" placeholder="Website form checkbox / verbal on call 29 Nov" /></Field>
            {consent.whatsapp_opt_in_source && <p className="text-[12px] text-faint">Recorded WhatsApp source: {consent.whatsapp_opt_in_source}</p>}
            <div className="flex justify-end"><SubmitButton size="sm" variant="secondary">Save consent</SubmitButton></div>
          </ActionForm>
        )}
      </div>
      {messages.length > 0 && (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto border-t border-line text-[12.5px]">
          {messages.map((m) => (
            <li key={m.id} className={cx("px-4 py-2.5", m.direction === "inbound" && "bg-surface-2/60")}>
              <div className="flex items-center justify-between gap-2"><span className="text-muted">{m.direction === "inbound" ? "← " : "→ "}{m.channel}{m.template ? ` · ${m.template}` : ""}</span><Badge tone={TONE[m.status] ?? "neutral"}>{m.status}</Badge></div>
              {m.body && <p className="mt-0.5 line-clamp-2">{m.body}</p>}
              {m.error && <p className="mt-0.5 text-faint">{m.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
