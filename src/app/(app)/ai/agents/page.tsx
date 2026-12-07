import { asUser } from "@/db/sql";
import { requireOwner } from "@/services/auth";
import { Card, CardHeader, PageHeader } from "@/ui/kit";
import { AgentEditor } from "../AiForms";

export const metadata = { title: "Configure agents" };

export default async function AgentsPage() {
  const u = await requireOwner();
  const agents = await asUser(u.userId, (tx) => tx<{ id: string; name: string; description: string | null; system_prompt: string; model: string; enabled: boolean }[]>`
    select id, name, description, system_prompt, model, enabled from agency.ai_agents order by created_at, name`);
  return (
    <>
      <PageHeader back={{ href: "/ai", label: "AI Center" }} title="Configure agents" description="Owner only. Prompts are sent with every request; client data is appended automatically when a conversation has a client." />
      <div className="flex flex-col gap-4">{agents.map((a) => <Card key={a.id}><CardHeader title={a.name} /><div className="p-5"><AgentEditor a={a} /></div></Card>)}</div>
    </>
  );
}
