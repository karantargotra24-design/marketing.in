"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireStaff } from "@/services/auth";
import { fail, ok, type ActionState } from "@/lib/actionState";

const schema = z.object({
  id: z.string().uuid().or(z.literal("")).optional().transform((v) => v || null),
  clientId: z.string().uuid("Choose a client"), name: z.string().trim().min(1, "Name is required").max(80),
  purpose: z.enum(["lead_qualification", "follow_up", "appointment_booking", "payment_reminder", "feedback", "support"]),
  languages: z.array(z.enum(["en", "hi", "pa", "ur", "dgo", "ks"])).min(1, "Pick at least one language"),
  greeting: z.string().trim().min(1, "Greeting is required").max(600), script: z.string().trim().max(8000),
  questions: z.string().max(3000).transform((v) => v.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 15)),
  knowledge: z.string().trim().max(12000), handoff_rule: z.string().trim().max(600), status: z.enum(["draft", "ready", "paused"]),
  provider_agent_id: z.string().trim().max(120).regex(/^[A-Za-z0-9_-]*$/, "ElevenLabs agent id: letters, numbers, _ and -").optional().default(""),
});

export async function saveVoiceAgentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = schema.safeParse({ ...Object.fromEntries(fd.entries()), languages: fd.getAll("languages") });
  if (!p.success) return fail(p.error.issues[0].message);
  const v = p.data;
  await asUser(u.userId, async (tx) => {
    const row = { client_id: v.clientId, name: v.name, purpose: v.purpose, languages: v.languages, greeting: v.greeting, script: v.script,
      qualification_questions: tx.json(v.questions as never), knowledge: v.knowledge || null, handoff_rule: v.handoff_rule || null, status: v.status,
      provider_agent_id: v.provider_agent_id || null };
    if (v.id) { await tx`update agency.voice_agents set ${tx(row)} where id = ${v.id}`; await audit(tx, u, "voice_agent.update", "voice_agent", v.id); }
    else { const [r] = await tx<{ id: string }[]>`insert into agency.voice_agents ${tx({ agency_id: u.agencyId, ...row })} returning id`; await audit(tx, u, "voice_agent.create", "voice_agent", r.id); }
  });
  revalidatePath("/voice");
  return ok("Voice agent saved");
}

export async function deleteVoiceAgentAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  await asUser(u.userId, (tx) => tx`delete from agency.voice_agents where id = ${id}`);
  revalidatePath("/voice");
}
