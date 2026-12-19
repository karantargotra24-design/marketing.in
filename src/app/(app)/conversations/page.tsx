import Link from "next/link";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/ui/kit";

export const metadata = { title: "Conversations" };

type Row = { lead_id: string; lead_name: string; phone: string | null; client_id: string; client_name: string; channel: "whatsapp" | "email"; direction: "inbound" | "outbound";
  body: string | null; template: string | null; status: string; created_at: string; total: number; unread: number; assignee: string | null; conv_status: string };

const CHANNELS = { whatsapp: "WhatsApp", email: "Email" } as const;
const STATUS_TONE: Record<string, "good" | "info" | "warn" | "bad" | "neutral"> = {
  received: "info", sent: "neutral", delivered: "good", read: "good", queued: "neutral", failed: "bad", bounced: "bad", complained: "bad", skipped: "warn" };
const VIEWS = [["open", "Open"], ["needs-reply", "Needs reply"], ["unread", "Unread"], ["mine", "Assigned to me"], ["unassigned", "Unassigned"], ["closed", "Closed"]] as const;
type View = (typeof VIEWS)[number][0];

/**
 * Shared inbox: one row per lead with WhatsApp or email history, newest activity first, with unread counts and assignment.
 * Opening a conversation marks it read. Access follows RLS (staff of the agency).
 */
export default async function Conversations({ searchParams }: { searchParams: Promise<{ channel?: string; client?: string; view?: string; q?: string }> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const channel = sp.channel === "whatsapp" || sp.channel === "email" ? sp.channel : null;
  const client = sp.client && /^[0-9a-f-]{36}$/.test(sp.client) ? sp.client : null;
  const view: View = (VIEWS.map((v) => v[0]) as readonly string[]).includes(sp.view ?? "") ? (sp.view as View) : "open";
  const q = (sp.q ?? "").trim().slice(0, 80) || null;
  const qDigits = q?.replace(/\D/g, "") ?? "";
  const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const { rows, clients, counts } = await asUser(u.userId, async (tx) => ({
    rows: await tx<Row[]>`
      select * from (
        select distinct on (m.lead_id) m.lead_id, l.name as lead_name, l.phone, c.id as client_id, c.name as client_name, m.channel, m.direction,
               m.body, m.template, m.status, m.created_at::text,
               count(*) over (partition by m.lead_id)::int as total,
               count(*) filter (where m.direction = 'inbound' and m.created_at > coalesce(cs.last_read_at, '-infinity'::timestamptz)) over (partition by m.lead_id)::int as unread,
               p.full_name as assignee, coalesce(cs.status, 'open') as conv_status, cs.assigned_to
          from agency.messages m join agency.leads l on l.id = m.lead_id join agency.clients c on c.id = l.client_id
          left join agency.conversation_state cs on cs.lead_id = m.lead_id left join agency.profiles p on p.id = cs.assigned_to
         where m.lead_id is not null and m.status <> 'skipped'
           and (${channel}::text is null or m.channel = ${channel}) and (${client}::uuid is null or l.client_id = ${client})
           and (${like}::text is null or l.name ilike ${like} or (${qDigits.length >= 4} and regexp_replace(coalesce(l.phone,''), '\\D', '', 'g') like ${`%${qDigits}%`})
                or exists (select 1 from agency.messages x where x.lead_id = m.lead_id and x.body ilike ${like}))
         order by m.lead_id, m.created_at desc
      ) last
      where case ${view}
        when 'closed' then conv_status = 'closed'
        when 'needs-reply' then conv_status = 'open' and direction = 'inbound'
        when 'unread' then unread > 0
        when 'mine' then assigned_to = ${u.userId} and conv_status = 'open'
        when 'unassigned' then assigned_to is null and conv_status = 'open'
        else conv_status = 'open' end
      order by created_at desc limit 200`,
    clients: await tx<{ id: string; name: string }[]>`select id, name from agency.clients where status <> 'archived' order by name`,
    counts: (await tx<{ unread: number; mine: number }[]>`
      select count(*) filter (where exists (select 1 from agency.messages m where m.lead_id = s.lead_id and m.direction = 'inbound' and m.created_at > coalesce(s.last_read_at, '-infinity'::timestamptz)))::int as unread,
             count(*) filter (where s.assigned_to = ${u.userId} and s.status = 'open')::int as mine
        from agency.conversation_state s`)[0],
  }));
  const href = (o: Record<string, string | null>) => { const p = new URLSearchParams(); const v = { channel, client, view: view === "open" ? null : view, q, ...o };
    for (const [k, x] of Object.entries(v)) if (x) p.set(k, x); const s = p.toString(); return `/conversations${s ? `?${s}` : ""}`; };
  const filtered = Boolean(channel || client || q || view !== "open");

  return (
    <>
      <PageHeader title="Conversations" description="Every WhatsApp and email thread in one place. Consent, opt-out, test mode and the WhatsApp 24-hour window are checked before anything is sent."
        actions={<LinkButton href="/integrations/whatsapp" size="sm" variant="secondary">WhatsApp settings</LinkButton>} />
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
        {VIEWS.map(([k, l]) => (
          <Link key={k} href={href({ view: k === "open" ? null : k })} className={`rounded-lg px-2.5 py-1.5 ${view === k ? "bg-ink text-surface" : "text-muted hover:bg-surface-2"}`}>
            {l}{k === "unread" && counts.unread ? ` · ${counts.unread}` : ""}{k === "mine" && counts.mine ? ` · ${counts.mine}` : ""}
          </Link>))}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px]">
        {([["All channels", null], ["WhatsApp", "whatsapp"], ["Email", "email"]] as const).map(([l, v]) => (
          <Link key={l} href={href({ channel: v })} className={`rounded-lg border px-2.5 py-1 ${channel === v ? "border-ink text-ink" : "border-line text-muted hover:bg-surface-2"}`}>{l}</Link>))}
        <form action="/conversations" className="ml-auto flex flex-wrap items-center gap-2">
          {channel && <input type="hidden" name="channel" value={channel} />}{view !== "open" && <input type="hidden" name="view" value={view} />}
          <label htmlFor="conv-q" className="sr-only">Search</label>
          <input id="conv-q" name="q" defaultValue={q ?? ""} placeholder="Name, phone or message text" className="input h-8 w-56 py-0 text-[13px]" />
          <label htmlFor="conv-client" className="sr-only">Client</label>
          <select id="conv-client" name="client" defaultValue={client ?? ""} className="input h-8 py-0 text-[13px]">
            <option value="">All clients</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="rounded-lg border border-line px-2.5 py-1 hover:bg-surface-2">Search</button>
        </form>
      </div>
      {rows.length === 0 ? (
        <Card><EmptyState title={filtered ? "Nothing matches" : "No conversations yet"}
          description="WhatsApp and email messages appear here once those integrations are connected and leads message you (or you message them from a lead)."
          action={filtered ? <LinkButton href="/conversations" size="sm">Clear filters</LinkButton> : <LinkButton href="/integrations/whatsapp" size="sm">Set up WhatsApp</LinkButton>} /></Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.lead_id}>
                <Link href={`/conversations/${r.lead_id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={r.unread ? "font-semibold" : "font-medium"}>{r.lead_name}</span>
                      <span className="text-[12.5px] text-muted">{r.client_name}</span>
                      {r.unread > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white" aria-label={`${r.unread} unread`}>{r.unread}</span>}
                      {r.direction === "inbound" && r.conv_status === "open" && <Badge tone="info">Needs reply</Badge>}
                      {r.conv_status === "closed" && <Badge>Closed</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-muted">
                      <span className="text-faint">{r.direction === "inbound" ? "They wrote" : "You sent"} · {CHANNELS[r.channel]}: </span>
                      {r.body?.slice(0, 160) || (r.template ? `Template “${r.template}”` : "(no text)")}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-[12px] text-faint">
                    <span>{formatDateTime(r.created_at)}</span>
                    <span className="flex items-center gap-1.5"><Badge tone={STATUS_TONE[r.status] ?? "neutral"}>{r.status}</Badge>{r.total} msg</span>
                    <span>{r.assignee ? `Assigned: ${r.assignee}` : "Unassigned"}</span>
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
