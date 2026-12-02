"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireOwner, requireStaff } from "@/services/auth";
import { runAgentChat } from "@/services/aiService";
import { anthropicConfigured } from "@/integrations/anthropic";
import { rateLimit } from "@/lib/rateLimit";
import { fail, ok, type ActionState } from "@/lib/actionState";
import { AI_MODEL_IDS } from "@/lib/aiModels";

export async function startConversationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = z.object({ agentId: z.string().uuid(), clientId: z.string().uuid().or(z.literal("")).transform((v) => v || null), message: z.string().trim().min(1, "Write a first message").max(8000) })
    .safeParse({ agentId: fd.get("agentId"), clientId: fd.get("clientId") ?? "", message: fd.get("message") });
  if (!p.success) return fail(p.error.issues[0].message);
  const id = await asUser(u.userId, async (tx) => {
    const [c] = await tx<{ id: string }[]>`insert into agency.ai_conversations (agency_id, client_id, agent_id, user_id, title)
      values (${u.agencyId}, ${p.data.clientId}, ${p.data.agentId}, ${u.userId}, ${p.data.message.slice(0, 80)}) returning id`;
    await tx`insert into agency.ai_messages (agency_id, conversation_id, role, content) values (${u.agencyId}, ${c.id}, 'user', ${p.data.message})`;
    return c.id;
  });
  if (anthropicConfigured()) await reply(u.userId, u.agencyId, id);
  redirect(`/ai/${id}`);
}

async function reply(userId: string, agencyId: string, conversationId: string) {
  return asUser(userId, async (tx) => {
    const [c] = await tx<{ client_id: string | null; system_prompt: string; model: string; enabled: boolean }[]>`
      select c.client_id, a.system_prompt, a.model, a.enabled from agency.ai_conversations c join agency.ai_agents a on a.id = c.agent_id where c.id = ${conversationId}`;
    if (!c) throw new Error("Conversation not found");
    if (!c.enabled) return { ok: false as const, error: "This agent is disabled" };
    return runAgentChat(tx, { agencyId, conversationId, systemPrompt: c.system_prompt, model: c.model, clientId: c.client_id });
  });
}

export async function sendMessageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const message = String(fd.get("message") ?? "").trim().slice(0, 8000);
  if (!message) return fail("Write a message");
  if (!anthropicConfigured()) return fail("AI is not connected. Set ANTHROPIC_API_KEY on the server (Integrations page).");
  const rl = rateLimit(`ai:${u.userId}`, 20, 60_000);
  if (!rl.ok) return fail(`Slow down: try again in ${rl.retryAfterSec}s`);
  await asUser(u.userId, (tx) => tx`insert into agency.ai_messages (agency_id, conversation_id, role, content) values (${u.agencyId}, ${id}, 'user', ${message})`);
  const r = await reply(u.userId, u.agencyId, id);
  revalidatePath(`/ai/${id}`);
  return r.ok ? ok() : fail(r.error);
}

export async function deleteConversationAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  await asUser(u.userId, (tx) => tx`delete from agency.ai_conversations where id = ${id}`);
  revalidatePath("/ai");
  redirect("/ai");
}

const agentSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(80), description: z.string().trim().max(400),
  system_prompt: z.string().trim().min(20, "Prompt is too short").max(12000), model: z.string().trim().refine((m) => AI_MODEL_IDS.includes(m), "Choose one of the listed models"),
  enabled: z.string().optional().transform((v) => v === "on"),
});
export async function updateAgentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const p = agentSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const { id, ...rest } = p.data;
  await asUser(u.userId, async (tx) => { await tx`update agency.ai_agents set ${tx(rest)} where id = ${id}`; await audit(tx, u, "ai_agent.update", "ai_agent", id, { name: rest.name, enabled: rest.enabled }); });
  revalidatePath("/ai/agents"); revalidatePath("/ai");
  return ok("Agent saved");
}
