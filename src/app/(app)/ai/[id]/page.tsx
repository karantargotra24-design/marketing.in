import { notFound } from "next/navigation";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { aiConfigured } from "@/integrations/ai";
import { formatDateTime } from "@/lib/format";
import { Badge, Notice, PageHeader, cx } from "@/ui/kit";
import { ConfirmSubmit } from "@/ui/forms";
import { ChatComposer } from "../AiForms";
import { deleteConversationAction } from "../actions";

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await asUser(u.userId, async (tx) => {
    const [c] = await tx<{ title: string; agent: string; client: string | null }[]>`
      select c.title, a.name as agent, cl.name as client from agency.ai_conversations c join agency.ai_agents a on a.id = c.agent_id left join agency.clients cl on cl.id = c.client_id where c.id = ${id}`;
    if (!c) return null;
    const msgs = await tx<{ id: string; role: string; content: string; model: string | null; tokens_in: number | null; tokens_out: number | null; duration_ms: number | null; created_at: Date }[]>`
      select id, role, content, model, tokens_in, tokens_out, duration_ms, created_at from agency.ai_messages where conversation_id = ${id} order by created_at`;
    return { c, msgs };
  });
  if (!d) notFound();
  const configured = aiConfigured();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/ai", label: "AI Center" }} title={d.c.title} description={<>{d.c.agent}{d.c.client && <> · context: <strong>{d.c.client}</strong></>}</>}
        actions={<form action={deleteConversationAction}><input type="hidden" name="id" value={id} /><ConfirmSubmit message="Delete this conversation?">Delete</ConfirmSubmit></form>} />
      {!configured && <div className="mb-4"><Notice tone="warn">Requires an AI connection: set FREE_AI_API_KEY (free open-source models) or ANTHROPIC_API_KEY to get replies.</Notice></div>}
      <ol className="flex flex-col gap-5 pb-4">
        {d.msgs.map((m) => (
          <li key={m.id} className={cx("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cx("max-w-[88%] rounded-2xl px-4 py-3 text-[14px] leading-relaxed",
              m.role === "user" ? "bg-ink text-surface" : m.role === "error" ? "border border-bad/30 bg-bad-soft text-bad" : "border border-line bg-surface")}>
              <p className="whitespace-pre-wrap">{m.content}</p>
              {m.role === "assistant" && <p className="mt-2 text-[11.5px] text-faint">{m.model} · {(m.tokens_in ?? 0) + (m.tokens_out ?? 0)} tokens · {((m.duration_ms ?? 0) / 1000).toFixed(1)}s</p>}
              {m.role === "error" && <p className="mt-1 text-[11.5px]"><Badge tone="bad">not answered</Badge> {formatDateTime(m.created_at)}</p>}
            </div>
          </li>
        ))}
      </ol>
      <ChatComposer id={id} configured={configured} />
    </div>
  );
}
