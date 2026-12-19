"use client";
import { Plus } from "lucide-react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { saveVoiceAgentAction } from "./actions";

export type VoiceAgent = { id: string; client_id: string; name: string; purpose: string; languages: string[]; greeting: string; script: string;
  qualification_questions: string[]; knowledge: string | null; handoff_rule: string | null; status: string; provider_agent_id: string | null };
const LANGS = [["en", "English"], ["hi", "Hindi"], ["pa", "Punjabi"], ["ur", "Urdu"], ["dgo", "Dogri"], ["ks", "Kashmiri"]];
export const PURPOSES: Record<string, string> = { lead_qualification: "Lead qualification", follow_up: "Follow-up", appointment_booking: "Appointment / test-drive booking",
  payment_reminder: "Payment reminder", feedback: "Feedback / NPS", support: "Customer support" };

export function VoiceAgentModal({ clients, agent }: { clients: { id: string; name: string }[]; agent?: VoiceAgent }) {
  return (
    <Modal trigger={agent ? "Edit" : <><Plus className="size-4" />New voice agent</>} triggerVariant={agent ? "secondary" : "primary"} triggerSize={agent ? "sm" : "md"} wide
      title={agent ? `Edit ${agent.name}` : "New voice agent"} description="Defines what the agent says, asks and when it hands over to a human.">
      {() => (
        <ActionForm action={saveVoiceAgentAction} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={agent?.id ?? ""} />
          <Field label="Client"><select name="clientId" defaultValue={agent?.client_id ?? clients[0]?.id} className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Agent name"><input name="name" required defaultValue={agent?.name} className="input" placeholder="Priya – showroom assistant" /></Field>
          <Field label="Purpose"><select name="purpose" defaultValue={agent?.purpose ?? "lead_qualification"} className="input">{Object.entries(PURPOSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Status"><select name="status" defaultValue={agent?.status ?? "draft"} className="input"><option value="draft">Draft</option><option value="ready">Ready (approved script)</option><option value="paused">Paused</option></select></Field>
          <fieldset className="sm:col-span-2"><legend className="mb-1.5 text-[13px] font-medium">Languages</legend>
            <div className="flex flex-wrap gap-3">{LANGS.map(([k, l]) => <label key={k} className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="languages" value={k} defaultChecked={(agent?.languages ?? ["en", "hi"]).includes(k)} className="accent-[var(--accent)]" />{l}</label>)}</div>
          </fieldset>
          <Field label="Opening line" className="sm:col-span-2"><textarea name="greeting" rows={2} required defaultValue={agent?.greeting} className="input" placeholder="Namaste! Main Priya, Jammu Motors se. Aapne Creta ke baare mein enquiry ki thi — kya abhi 2 minute baat ho sakti hai?" /></Field>
          <Field label="Qualification questions (one per line)" className="sm:col-span-2"><textarea name="questions" rows={4} defaultValue={agent?.qualification_questions.join("\n")} className="input" placeholder={"Which model and variant?\nPurchase timeline?\nExchange vehicle?\nFinance or full payment?"} /></Field>
          <Field label="Call flow / script" className="sm:col-span-2"><textarea name="script" rows={4} defaultValue={agent?.script} className="input" placeholder="Confirm interest → ask questions → offer test drive slot → confirm on WhatsApp" /></Field>
          <Field label="Knowledge (offers, prices, FAQs)" className="sm:col-span-2"><textarea name="knowledge" rows={3} defaultValue={agent?.knowledge ?? ""} className="input" /></Field>
          <Field label="ElevenLabs agent ID (for live calls)" className="sm:col-span-2" hint="Create the agent in ElevenLabs with this script, then paste its ID. Leave empty until approved."><input name="provider_agent_id" defaultValue={agent?.provider_agent_id ?? ""} className="input" placeholder="agent_…" /></Field>
          <Field label="Hand over to a human when…" className="sm:col-span-2"><input name="handoff_rule" defaultValue={agent?.handoff_rule ?? ""} className="input" placeholder="Customer asks for final on-road price or is angry" /></Field>
          <div className="flex justify-end sm:col-span-2"><SubmitButton>Save</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}
