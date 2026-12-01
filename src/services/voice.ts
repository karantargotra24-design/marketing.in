import "server-only";
import { DISABLED_DETAIL, isProviderDisabled } from "@/integrations/state";
import { asSystem } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import { addActivity, rescoreLead } from "@/db/crm";
import { hasEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { toE164India } from "./messaging";

/** ElevenLabs Agents outbound calling over a Twilio (or SIP) number registered in ElevenLabs. */
export const voiceConfigured = () => hasEnv("ELEVENLABS_API_KEY", "ELEVENLABS_PHONE_NUMBER_ID");
const BASE = () => process.env.ELEVENLABS_API_BASE || "https://api.elevenlabs.io";

/** Calling window in IST, default 10:00–19:00 (conservative; confirm with TRAI/TCCCPR advice before launch). */
export function withinCallingHours(now = new Date(), window = process.env.VOICE_CALL_HOURS || "10-19") {
  const [from, to] = window.split("-").map(Number);
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(now));
  return h >= from && h < to;
}

/** Pure policy check (unit-tested). */
export function callPolicy(l: { phone: string | null; call_consent: boolean }, agent: { status: string; provider_agent_id: string | null }, now = new Date()): string | null {
  if (!agent.provider_agent_id) return "Voice agent is not linked to an ElevenLabs agent id";
  if (agent.status !== "ready") return "Voice agent is not approved (status must be Ready)";
  if (!l.call_consent) return "No call consent recorded for this lead";
  if (!toE164India(l.phone)) return "Lead has no valid phone number";
  if (!withinCallingHours(now)) return `Outside calling hours (${process.env.VOICE_CALL_HOURS || "10-19"} IST)`;
  return null;
}

export async function startAiCall(leadId: string, voiceAgentId: string, userId: string): Promise<{ ok: boolean; detail: string }> {
  if (!voiceConfigured()) return { ok: false, detail: "Voice calling not connected (ELEVENLABS_API_KEY, ELEVENLABS_PHONE_NUMBER_ID)" };
  return asSystem(async (tx) => {
    const [l] = await tx<{ agency_id: string; client_id: string; name: string; phone: string | null; call_consent: boolean; interest: string | null }[]>`
      select agency_id, client_id, name, phone, call_consent, interest from agency.leads where id = ${leadId}`;
    const [a] = await tx<{ id: string; client_id: string; status: string; provider_agent_id: string | null }[]>`
      select id, client_id, status, provider_agent_id from agency.voice_agents where id = ${voiceAgentId}`;
    if (!l || !a || a.client_id !== l.client_id) return { ok: false, detail: "Lead and voice agent must belong to the same client" };
    if (await isProviderDisabled(l.agency_id, "voice", tx)) return { ok: false, detail: DISABLED_DETAIL.voice };
    const planBlock = await featureBlock(tx, l.client_id, "voice");
    if (planBlock) return { ok: false, detail: planBlock };
    const blocked = callPolicy(l, a);
    if (blocked) return { ok: false, detail: blocked };
    const res = await fetch(`${BASE()}/v1/convai/twilio/outbound-call`, { method: "POST", signal: AbortSignal.timeout(20000),
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
      body: JSON.stringify({ agent_id: a.provider_agent_id, agent_phone_number_id: process.env.ELEVENLABS_PHONE_NUMBER_ID, to_number: `+${toE164India(l.phone)}`,
        conversation_initiation_client_data: { dynamic_variables: { lead_name: l.name, interest: l.interest ?? "" } } }) }).catch((e) => { void log.error("voice.call", e); return null; });
    const json = (await res?.json().catch(() => ({}))) as { conversation_id?: string; callSid?: string; message?: string; detail?: unknown } | undefined;
    if (!res || !res.ok || !json?.conversation_id) return { ok: false, detail: `ElevenLabs ${res?.status ?? "network error"}: ${json?.message ?? JSON.stringify(json?.detail ?? "")}`.slice(0, 300) };
    await tx`insert into agency.calls (agency_id, client_id, lead_id, voice_agent_id, direction, handled_by, status, provider, provider_call_id, user_id)
             values (${l.agency_id}, ${l.client_id}, ${leadId}, ${a.id}, 'outbound', 'ai', 'queued', 'elevenlabs', ${json.conversation_id}, ${userId})`;
    await addActivity(tx, { agencyId: l.agency_id, clientId: l.client_id, leadId, type: "call", body: "AI call started (ElevenLabs)", userId });
    return { ok: true, detail: "Call started" };
  });
}

type PostCall = { type?: string; data?: { conversation_id?: string; status?: string; transcript?: { role?: string; message?: string | null }[];
  analysis?: { call_successful?: string; transcript_summary?: string; data_collection_results?: Record<string, { value?: unknown }> }; metadata?: { call_duration_secs?: number } } };

/** Post-call webhook (verified): stores transcript + summary, maps outcome, hands off to a human when needed. */
export async function processVoiceWebhook(p: PostCall) {
  const d = p.data; if (!d?.conversation_id) return { updated: 0 };
  return asSystem(async (tx) => {
    const [c] = await tx<{ id: string; agency_id: string; client_id: string; lead_id: string | null }[]>`select id, agency_id, client_id, lead_id from agency.calls where provider_call_id = ${d.conversation_id!}`;
    if (!c) return { updated: 0 };
    if (p.type === "call_initiation_failure") {
      await tx`update agency.calls set status = 'failed', summary = 'Call could not be started' where id = ${c.id}`;
      return { updated: 1 };
    }
    const transcript = (d.transcript ?? []).map((t) => `${t.role === "agent" ? "Agent" : "Lead"}: ${t.message ?? ""}`).join("\n").slice(0, 100000);
    const success = d.analysis?.call_successful;
    const interested = String(d.analysis?.data_collection_results?.interested?.value ?? "").toLowerCase();
    const outcome = interested === "true" || interested === "yes" ? "interested" : success === "failure" ? "other" : null;
    await tx`update agency.calls set status = 'completed', transcript = ${transcript}, summary = ${d.analysis?.transcript_summary?.slice(0, 4000) ?? null},
             duration_sec = ${d.metadata?.call_duration_secs ?? null}, outcome = ${outcome} where id = ${c.id}`;
    if (c.lead_id) {
      await addActivity(tx, { agencyId: c.agency_id, clientId: c.client_id, leadId: c.lead_id, type: "call", actorType: "agent",
        body: `AI call completed${outcome ? ` · ${outcome}` : ""}\n${d.analysis?.transcript_summary ?? ""}`.trim() });
      await tx`update agency.leads set last_contacted_at = now() where id = ${c.lead_id}`;
      // Human hand-off: create an urgent task for the lead owner after every AI call.
      await tx`insert into agency.tasks (agency_id, client_id, lead_id, title, due_at, assignee_id, priority)
               select ${c.agency_id}, ${c.client_id}, ${c.lead_id}, ${"Review AI call and follow up"}, now() + interval '2 hours', owner_id, 'high' from agency.leads where id = ${c.lead_id}`;
      await rescoreLead(tx, c.lead_id);
    }
    return { updated: 1 };
  });
}
