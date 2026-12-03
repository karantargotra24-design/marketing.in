import Link from "next/link";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/ui/kit";

export const metadata = { title: "Conversations" };

type Row = { lead_id: string; lead_name: string; client_id: string; client_name: string; channel: "whatsapp" | "email"; direction: "inbound" | "outbound";
  body: string | null; template: string | null; status: string; created_at: string; total: number; inbound: number };

const CHANNELS = { whatsapp: "WhatsApp", email: "Email" } as const;
const STATUS_TONE: Record<string, "good" | "info" | "warn" | "bad" | "neutral"> = {
  received: "info", sent: "neutral", delivered: "good", read: "good", queued: "neutral", failed: "bad", bounced: "bad", complained: "bad", skipped: "warn" };

/**
 * Unified inbox: one row per lead with WhatsApp or email history, newest activity first. Replies happen in the lead's Engage
 * panel, which enforces consent, STOP opt-out and the WhatsApp 24-hour window. Access follows RLS (staff of the agency).
 */
export default async function Conversations({ searchParams }: { searchParams: Promise<{ channel?: string; client?: string; view?: string }> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const channel = sp.channel === "whatsapp" || sp.channel === "email" ? sp.channel : null;
  const client = sp.client && /^[0-9a-f-]{36}$/.test(sp.client) ? sp.client : null;
  const needsReply = sp.view === "needs-reply";
  const { rows, clients } = await asUser(u.userId, async (tx) => ({
    rows: await tx<Row[]>`
      select * from (
        select distinct on (m.lead_id) m.lead_id, l.name as lead_name, c.id as client_id, c.name as client_name, m.channel, m.direction,
               m.body, m.template, m.status, m.created_at::text,
               count(*) over (partition by m.lead_id)::int as total,
               count(*) filter (where m.direction = 'inbound') over (partition by m.lead_id)::int as inbound
          from agency.messages m join agency.leads l on l.id = m.lead_id join agency.clients c on c.id = l.client_id
         where m.lead_id is not null and m.status <> 'skipped'
           and (${channel}::text is null or m.channel = ${channel}) and (${client}::uuid is null or l.client_id = ${client})
         order by m.lead_id, m.created_at desc
      ) last where (${!needsReply} or last.direction = 'inbound')
      order by created_at desc limit 200`,
    clients: await tx<{ id: string; name: string }[]>`select id, name from agency.clients where status <> 'archived' order by name`,
  }));
  const q = (o: Record<string, string | null>) => { const p = new URLSearchParams(); const v = { channel, client, view: needsReply ? "needs-reply" : null, ...o };
    for (const [k, x] of Object.entries(v)) if (x) p.set(k, x); const s = p.toString(); return `/conversations${s ? `?${s}` : ""}`; };

  return (
    <>
      <PageHeader title="Conversations" description="Every WhatsApp and email thread in one place. Open a conversation to reply: consent, opt-out and the WhatsApp 24-hour window are checked there." />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px]">
        {([["All", null], ["WhatsApp", "whatsapp"], ["Email", "email"]] as const).map(([l, v]) => (
          <Link key={l} href={q({ channel: v })} className={`rounded-lg px-2.5 py-1.5 ${channel === v ? "bg-ink text-surface" : "text-muted hover:bg-surface-2"}`}>{l}</Link>))}
        <span className="mx-1 h-5 w-px bg-line" />
        <Link href={q({ view: needsReply ? null : "needs-reply" })} className={`rounded-lg px-2.5 py-1.5 ${needsReply ? "bg-ink text-surface" : "text-muted hover:bg-surface-2"}`}>Needs reply</Link>
        <form action="/conversations" className="ml-auto flex items-center gap-2">
          {channel && <input type="hidden" name="channel" value={channel} />}{needsReply && <input type="hidden" name="view" value="needs-reply" />}
          <label htmlFor="conv-client" className="sr-only">Client</label>
          <select id="conv-client" name="client" defaultValue={client ?? ""} className="input h-8 py-0 text-[13px]">
            <option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="rounded-lg border border-line px-2.5 py-1 hover:bg-surface-2">Filter</button>
        </form>
      </div>
      {rows.length === 0 ? (
        <Card><EmptyState title={needsReply ? "Nothing waiting for a reply" : "No conversations yet"}
          description="WhatsApp and email messages appear here once those integrations are connected and leads message you (or you message them from a lead)."
          action={channel || client || needsReply ? <LinkButton href="/conversations" size="sm">Clear filters</LinkButton> : <LinkButton href="/integrations" size="sm">Integrations</LinkButton>} /></Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.lead_id}>
                <Link href={`/leads/${r.lead_id}#engage`} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{r.lead_name}</span>
                      <span className="text-[12.5px] text-muted">{r.client_name}</span>
                      {r.direction === "inbound" && <Badge tone="info">Needs reply</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-muted">
                      <span className="text-faint">{r.direction === "inbound" ? "They wrote" : "You sent"} · {CHANNELS[r.channel]}: </span>
                      {r.body?.slice(0, 160) || (r.template ? `Template “${r.template}”` : "(no text)")}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-[12px] text-faint">
                    <span>{formatDateTime(r.created_at)}</span>
                    <span className="flex items-center gap-1.5"><Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{r.status}</Badge>{r.total} msg</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
