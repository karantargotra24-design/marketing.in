import Link from "next/link";
import { Bot, MessageSquare } from "lucide-react";
import { asUser } from "@/db/sql";
import { listClients } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { aiConfigured, DEFAULT_MODEL } from "@/integrations/ai";
import { relativeTime } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, LinkButton, Notice, PageHeader } from "@/ui/kit";
import { StartChat } from "./AiForms";

export const metadata = { title: "AI Center" };

export default async function AiPage({ searchParams }: { searchParams: Promise<{ agent?: string }> }) {
  const u = await requireStaff();
  const { agent } = await searchParams;
  const configured = aiConfigured();
  const d = await asUser(u.userId, async (tx) => ({
    agents: await tx<{ id: string; key: string; name: string; description: string | null; model: string; enabled: boolean }[]>`select id, key, name, description, model, enabled from agency.ai_agents order by created_at, name`,
    convos: await tx<{ id: string; title: string; updated_at: Date; agent: string; client: string | null; n: number }[]>`
      select c.id, c.title, c.updated_at, a.name as agent, cl.name as client, (select count(*) from agency.ai_messages m where m.conversation_id = c.id)::int as n
        from agency.ai_conversations c join agency.ai_agents a on a.id = c.agent_id left join agency.clients cl on cl.id = c.client_id order by c.updated_at desc limit 30`,
    clients: await listClients(tx),
  }));
  const enabled = d.agents.filter((a) => a.enabled);
  return (
    <>
      <PageHeader title="AI Intelligence Center" description="Specialised agents that work from your real client data: strategy, sales, support, research, content, lead qualification and workflow design."
        actions={u.role === "owner" ? <LinkButton href="/ai/agents">Configure agents</LinkButton> : undefined} />
      {!configured && <div className="mb-4"><Notice tone="warn"><strong>Requires an AI connection.</strong> Set <code>FREE_AI_API_KEY</code> (free open-source models, default {DEFAULT_MODEL.replace("free:", "")}) or <code>ANTHROPIC_API_KEY</code> on the server to get replies. Everything else here works and is saved. See <Link href="/integrations" className="underline">Integrations</Link>.</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-4">
          <Card><CardHeader title="New conversation" /><div className="p-5">
            {enabled.length ? <StartChat agents={enabled.map((a) => ({ id: a.id, name: a.name }))} clients={d.clients.map((c) => ({ id: c.id, name: c.name }))} configured={configured} defaultAgent={d.agents.find((a) => a.key === agent)?.id} />
              : <p className="text-[13px] text-muted">No agents enabled. {u.role === "owner" ? "Enable one in Configure agents." : "Ask the owner to enable one."}</p>}
          </div></Card>
          <div className="grid gap-3 sm:grid-cols-2">
            {d.agents.map((a) => (
              <Link key={a.id} href={`/ai?agent=${a.key}`} className="rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line-strong">
                <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-[14px] font-semibold"><Bot className="size-4 text-accent" />{a.name}</span>{!a.enabled && <Badge>off</Badge>}</div>
                <p className="mt-1.5 text-[12.5px] text-muted">{a.description}</p>
              </Link>
            ))}
          </div>
        </div>
        <Card className="self-start">
          <CardHeader title="Your conversations" />
          {d.convos.length === 0 ? <EmptyState icon={<MessageSquare className="size-5" />} title="No conversations yet" /> : (
            <ul className="divide-y divide-line">
              {d.convos.map((c) => (
                <li key={c.id}><Link href={`/ai/${c.id}`} className="block px-5 py-3 hover:bg-surface-2">
                  <p className="truncate text-[13.5px] font-medium">{c.title}</p>
                  <p className="mt-0.5 text-[12px] text-muted">{c.agent}{c.client ? ` · ${c.client}` : ""} · {c.n} msgs · {relativeTime(c.updated_at)}</p>
                </Link></li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
