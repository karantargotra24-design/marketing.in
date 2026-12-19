import "server-only";
import { DISABLED_DETAIL, isProviderDisabled } from "@/integrations/state";
import type { Tx } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import { addActivity } from "@/db/crm";
import { AI_SETUP_HINT, aiConfigured, chat, DEFAULT_MODEL, modelConfigured, type ChatTurn } from "@/integrations/ai";
import { formatINR } from "@/lib/format";
import { DEFAULT_AGENTS } from "./aiAgents";
import { DEFAULT_AGENT_MODEL, providerOf } from "@/lib/aiModels";
import { aiQuotaBlock } from "./aiQuota";

/** Creates the default agents for an agency if it has none (idempotent). One statement: one network round trip. */
export async function ensureDefaultAgents(tx: Tx, agencyId: string) {
  const rows = DEFAULT_AGENTS.map((a) => ({
    agency_id: agencyId, key: a.key, name: a.name, description: a.description, system_prompt: a.prompt, model: DEFAULT_AGENT_MODEL[a.key] ?? DEFAULT_MODEL,
  }));
  await tx`insert into agency.ai_agents ${tx(rows, "agency_id", "key", "name", "description", "system_prompt", "model")} on conflict (agency_id, key) do nothing`;
}

/** Real numbers from the database for one client, given to the model as context (never invented). */
export async function clientContext(tx: Tx, clientId: string): Promise<string> {
  const [c] = await tx<{ name: string; industry: string | null; city: string | null; monthly_budget: number | null; notes: string | null }[]>`
    select name, industry, city, monthly_budget, notes from agency.clients where id = ${clientId}`;
  if (!c) return "";
  const stages = await tx<{ label: string; n: number }[]>`
    select s.label, count(l.id)::int as n from agency.pipeline_stages s left join agency.leads l on l.stage_id = s.id
     where s.client_id = ${clientId} group by s.label, s.position order by s.position`;
  const sources = await tx<{ source: string; n: number }[]>`
    select source, count(*)::int as n from agency.leads where client_id = ${clientId} and created_at > now() - interval '30 days' group by source order by n desc`;
  const [m] = await tx<{ spend: number; leads: number; clicks: number; impressions: number }[]>`
    select coalesce(sum(spend),0) as spend, coalesce(sum(leads),0)::int as leads, coalesce(sum(clicks),0)::int as clicks, coalesce(sum(impressions),0)::int as impressions
      from agency.campaign_metrics where client_id = ${clientId} and date > current_date - 30`;
  return [
    `CLIENT DATA (from the ScapeMedia database, last 30 days where noted):`,
    `Business: ${c.name}${c.industry ? `, ${c.industry}` : ""}${c.city ? `, ${c.city}` : ""}. Monthly budget: ${formatINR(c.monthly_budget)}.`,
    c.notes ? `Notes: ${c.notes}` : "",
    `Pipeline: ${stages.map((s) => `${s.label} ${s.n}`).join(", ") || "no stages"}.`,
    `New leads by source (30d): ${sources.map((s) => `${s.source} ${s.n}`).join(", ") || "none"}.`,
    `Ad metrics (30d): spend ${formatINR(m.spend)}, ${m.impressions} impressions, ${m.clicks} clicks, ${m.leads} leads${m.leads ? `, CPL ${formatINR(m.spend / m.leads)}` : ""}.`,
  ].filter(Boolean).join("\n");
}

export async function runAgentChat(tx: Tx, input: { agencyId: string; conversationId: string; systemPrompt: string; model: string; clientId: string | null }) {
  const history = await tx<{ role: "user" | "assistant" | "error"; content: string }[]>`
    select role, content from agency.ai_messages where conversation_id = ${input.conversationId} order by created_at desc limit 30`;
  const turns: ChatTurn[] = history.reverse().filter((m) => m.role !== "error").map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  const provider = providerOf(input.model);
  if (await isProviderDisabled(input.agencyId, provider, tx)) {
    await tx`insert into agency.ai_messages (agency_id, conversation_id, role, content) values (${input.agencyId}, ${input.conversationId}, 'error', ${DISABLED_DETAIL[provider]})`;
    return { ok: false as const, error: DISABLED_DETAIL[provider], retryable: false };
  }
  const quota = await aiQuotaBlock(input.agencyId);
  if (quota) {
    await tx`insert into agency.ai_messages (agency_id, conversation_id, role, content) values (${input.agencyId}, ${input.conversationId}, 'error', ${quota})`;
    return { ok: false as const, error: quota, retryable: false };
  }
  const ctx = input.clientId ? await clientContext(tx, input.clientId) : "";
  const system = ctx ? `${input.systemPrompt}\n\n${ctx}` : input.systemPrompt;
  const res = await chat(system, turns, { model: input.model });
  if (res.ok) {
    await tx`insert into agency.ai_messages (agency_id, conversation_id, role, content, provider, model, tokens_in, tokens_out, duration_ms)
             values (${input.agencyId}, ${input.conversationId}, 'assistant', ${res.text}, ${res.provider}, ${res.model}, ${res.tokensIn}, ${res.tokensOut}, ${res.durationMs})`;
  } else {
    await tx`insert into agency.ai_messages (agency_id, conversation_id, role, content) values (${input.agencyId}, ${input.conversationId}, 'error', ${res.error})`;
  }
  await tx`update agency.ai_conversations set updated_at = now() where id = ${input.conversationId}`;
  return res;
}

/** Lead qualification agent: writes its assessment to the lead's timeline. */
export async function qualifyLeadWithAi(tx: Tx, agencyId: string, leadId: string): Promise<{ ok: true } | { ok: false; configured: boolean; error: string }> {
  if (!aiConfigured()) return { ok: false, configured: false, error: `AI not connected. ${AI_SETUP_HINT}` };
  const [agent] = await tx<{ system_prompt: string; model: string; enabled: boolean }[]>`
    select system_prompt, model, enabled from agency.ai_agents where agency_id = ${agencyId} and key = 'lead_qualifier'`;
  if (!agent?.enabled) return { ok: false, configured: true, error: "Lead Qualification Agent is disabled" };
  if (!modelConfigured(agent.model)) return { ok: false, configured: false, error: `The Lead Qualification Agent uses ${agent.model}, whose provider is not connected. ${AI_SETUP_HINT}` };
  const quota = await aiQuotaBlock(agencyId);
  if (quota) return { ok: false, configured: true, error: quota };
  if (await isProviderDisabled(agencyId, providerOf(agent.model), tx)) return { ok: false, configured: true, error: DISABLED_DETAIL[providerOf(agent.model)] };
  const [l] = await tx<{ client_id: string; name: string; source: string; city: string | null; interest: string | null; budget: number | null; score: number; stage: string | null }[]>`
    select l.client_id, l.name, l.source, l.city, l.interest, l.budget, l.score, s.label as stage
      from agency.leads l left join agency.pipeline_stages s on s.id = l.stage_id where l.id = ${leadId} and l.agency_id = ${agencyId}`;
  const planBlock = l ? await featureBlock(tx, l.client_id, "ai") : null;
  if (planBlock) return { ok: false, configured: true, error: planBlock };
  if (!l) return { ok: false, configured: true, error: "Lead not found" };
  const acts = await tx<{ type: string; body: string; created_at: Date }[]>`
    select type, body, created_at from agency.activities where lead_id = ${leadId} order by created_at desc limit 15`;
  const ctx = await clientContext(tx, l.client_id);
  const prompt = [
    `Lead: ${l.name}. Source: ${l.source}. City: ${l.city ?? "unknown"}. Interest: ${l.interest ?? "unknown"}. Budget: ${formatINR(l.budget)}. Stage: ${l.stage ?? "none"}. Rule-based score: ${l.score}/100.`,
    `Recent history (newest first):`, ...acts.map((a) => `- [${a.type}] ${a.body}`),
  ].join("\n");
  const res = await chat(`${agent.system_prompt}\n\n${ctx}`, [{ role: "user", content: prompt }], { model: agent.model, effort: "low", maxTokens: 4000 });
  if (!res.ok) return { ok: false, configured: true, error: res.error };
  await addActivity(tx, { agencyId, clientId: l.client_id, leadId, type: "ai", body: res.text, actorType: "agent" });
  return { ok: true };
}
