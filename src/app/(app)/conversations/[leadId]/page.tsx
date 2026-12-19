import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCircle, Check, CheckCheck, Clock, Paperclip } from "lucide-react";
import { asUser } from "@/db/sql";
import { listStaff } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { aiConfigured } from "@/integrations/ai";
import { loadWaSettings, whatsappConfigured } from "@/services/messaging";
import { effectiveMode, toE164 } from "@/lib/whatsappRules";
import { formatDateTime } from "@/lib/format";
import { nowMs } from "@/lib/clock";
import { Badge, Card, CardHeader, PageHeader, StageBadge, cx } from "@/ui/kit";
import { AssignForm, Composer, EscalateForm, NoteForm, StatusButton, Suggestions } from "./ThreadForms";

export const metadata = { title: "Conversation" };

type Msg = { id: string; channel: string; direction: string; kind: string; template: string | null; body: string | null; status: string; error: string | null;
  media_type: string | null; created_at: Date; sender: string | null; triggered_by: string };

function StatusIcon({ s }: { s: string }) {
  if (s === "read") return <CheckCheck className="size-3.5 text-info" aria-label="Read" />;
  if (s === "delivered") return <CheckCheck className="size-3.5" aria-label="Delivered" />;
  if (s === "sent") return <Check className="size-3.5" aria-label="Sent" />;
  if (s === "queued") return <Clock className="size-3.5" aria-label="Queued" />;
  if (s === "failed" || s === "bounced") return <AlertCircle className="size-3.5 text-bad" aria-label="Failed" />;
  return <span className="text-[11px]">{s}</span>;
}

/** One conversation: thread, composer, assignment, internal notes and AI drafts that a person approves. Opening it marks it read. */
export default async function ConversationPage({ params }: { params: Promise<{ leadId: string }> }) {
  const u = await requireStaff();
  const { leadId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(leadId)) notFound();
  const d = await asUser(u.userId, async (tx) => {
    const [lead] = await tx<{ id: string; name: string; phone: string | null; email: string | null; client_id: string; client_name: string; stage: string | null; stage_kind: string | null;
      owner: string | null; whatsapp_opt_in: boolean; whatsapp_opted_out_at: Date | null; last_inbound_whatsapp_at: Date | null; source: string }[]>`
      select l.id, l.name, l.phone, l.email, l.client_id, c.name as client_name, s.label as stage, s.kind as stage_kind, p.full_name as owner, l.source,
             l.whatsapp_opt_in, l.whatsapp_opted_out_at, l.last_inbound_whatsapp_at
        from agency.leads l join agency.clients c on c.id = l.client_id left join agency.pipeline_stages s on s.id = l.stage_id left join agency.profiles p on p.id = l.owner_id
       where l.id = ${leadId}`;
    if (!lead) return null;
    const [cs] = await tx<{ assigned_to: string | null; status: string }[]>`select assigned_to, status from agency.conversation_state where lead_id = ${leadId}`;
    const msgs = await tx<Msg[]>`
      select m.id, m.channel, m.direction, m.kind, m.template, m.body, m.status, m.error, m.media_type, m.created_at, p.full_name as sender, m.triggered_by
        from agency.messages m left join agency.profiles p on p.id = m.user_id where m.lead_id = ${leadId} order by m.created_at desc limit 200`;
    const notes = await tx<{ id: string; body: string; created_at: Date; author: string | null }[]>`
      select n.id, n.body, n.created_at, p.full_name as author from agency.conversation_notes n left join agency.profiles p on p.id = n.user_id
       where n.lead_id = ${leadId} order by n.created_at desc limit 50`;
    const suggestions = await tx<{ id: string; body: string; status: string; detail: string | null; created_at: Date }[]>`
      select id, body, status, detail, created_at from agency.ai_reply_suggestions where lead_id = ${leadId} order by created_at desc limit 5`;
    const templates = await tx<{ name: string; language: string }[]>`select name, language from agency.whatsapp_templates where status = 'APPROVED' order by name`;
    const settings = await loadWaSettings(tx, u.agencyId);
    const staff = (await listStaff(tx)).filter((s) => s.active && s.role !== "client").map((s) => ({ id: s.id, name: s.full_name || s.email || "Team member" }));
    // Opening the conversation marks it read for the team.
    await tx`insert into agency.conversation_state (lead_id, agency_id, client_id, last_read_at) values (${leadId}, ${u.agencyId}, ${lead.client_id}, now())
             on conflict (lead_id) do update set last_read_at = now()`;
    return { lead, cs, msgs: msgs.reverse(), notes, suggestions, templates, settings, staff };
  });
  if (!d) notFound();
  const { lead } = d;
  const now = nowMs();
  const lastIn = lead.last_inbound_whatsapp_at ? new Date(lead.last_inbound_whatsapp_at).getTime() : 0;
  const windowLeftH = Math.max(0, Math.floor((lastIn + 24 * 3600e3 - now) / 3600e3));
  const windowOpen = lastIn > 0 && now - lastIn < 24 * 3600e3;
  const mode = effectiveMode(d.settings);
  const to = toE164(lead.phone);
  const testBlocked = mode === "test" && (!to || !d.settings.test_recipients.includes(to));
  const pending = d.suggestions.filter((s) => s.status === "pending");

  return (
    <>
      <PageHeader title={lead.name} back={{ href: "/conversations", label: "Conversations" }}
        description={<>{lead.client_name} · {lead.phone ?? "no phone"} · <Link href={`/leads/${lead.id}`} className="underline">Open lead</Link></>}
        actions={<><StageBadge label={lead.stage} kind={lead.stage_kind} /><StatusButton leadId={lead.id} status={d.cs?.status === "closed" ? "closed" : "open"} /></>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="flex min-h-[520px] flex-col overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-[12.5px]">
            {lead.whatsapp_opted_out_at ? <Badge tone="bad">Opted out (STOP)</Badge> : windowOpen ? <Badge tone="good">24h window open · {windowLeftH}h left</Badge> : <Badge tone="warn">Window closed · templates only</Badge>}
            <Badge tone={lead.whatsapp_opt_in ? "good" : "neutral"}>Opt-in: {lead.whatsapp_opt_in ? "yes" : "no"}</Badge>
            <Badge tone={mode === "production" ? "accent" : "info"}>{mode === "production" ? "Production" : "Test mode"}</Badge>
            {testBlocked && <span className="text-muted">This number isn&apos;t a test recipient, so sending is blocked in test mode.</span>}
          </div>
          <ol className="flex flex-1 flex-col gap-2 overflow-y-auto bg-surface-2/40 px-4 py-4" aria-label="Messages">
            {d.msgs.length === 0 && <li className="m-auto text-[13px] text-muted">No messages yet.</li>}
            {d.msgs.map((m) => {
              const out = m.direction === "outbound";
              return (
                <li key={m.id} className={cx("max-w-[80%] rounded-xl px-3 py-2 text-[13.5px] shadow-[var(--shadow)]", out ? "self-end bg-ink text-surface" : "self-start border border-line bg-surface")}>
                  {m.channel === "email" && <p className={cx("mb-0.5 text-[11px]", out ? "opacity-70" : "text-faint")}>Email</p>}
                  {m.template && <p className={cx("mb-0.5 text-[11px]", out ? "opacity-70" : "text-faint")}>Template · {m.template}</p>}
                  {m.media_type && <p className={cx("mb-0.5 flex items-center gap-1 text-[11px]", out ? "opacity-70" : "text-faint")}><Paperclip className="size-3" aria-hidden />{m.media_type} (open in WhatsApp)</p>}
                  {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                  {m.error && <p className={cx("mt-1 text-[12px]", out ? "text-red-300" : "text-bad")}>{m.error}</p>}
                  <p className={cx("mt-1 flex items-center justify-end gap-1 text-[11px]", out ? "opacity-70" : "text-faint")}>
                    {out && (m.triggered_by === "automation" ? "Automation · " : m.sender ? `${m.sender} · ` : "")}{formatDateTime(m.created_at)}{out && <StatusIcon s={m.status} />}
                  </p>
                </li>
              );
            })}
          </ol>
          <div className="border-t border-line p-3">
            <Composer leadId={lead.id} windowOpen={windowOpen} disabled={!whatsappConfigured() || Boolean(lead.whatsapp_opted_out_at)} templates={d.templates} />
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="AI reply" description="Drafts only. Nothing is sent until you press Send." />
            <div className="px-4 py-3"><Suggestions leadId={lead.id} pending={pending.map((s) => ({ id: s.id, body: s.body }))} aiReady={aiConfigured()} canSend={windowOpen && !testBlocked && !lead.whatsapp_opted_out_at} />
              {d.suggestions.filter((s) => s.status !== "pending").slice(0, 3).map((s) => (
                <p key={s.id} className="mt-2 truncate text-[12px] text-faint">{formatDateTime(s.created_at)} · {s.status}{s.detail ? `: ${s.detail}` : ""}</p>))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Assignment" />
            <div className="px-4 py-3"><AssignForm leadId={lead.id} current={d.cs?.assigned_to ?? ""} staff={d.staff} />
              <p className="mt-2 text-[12px] text-faint">Lead owner: {lead.owner ?? "none"}</p></div>
          </Card>
          <Card>
            <CardHeader title="Internal notes" description="Team only, never sent." />
            <div className="px-4 py-3">
              <NoteForm leadId={lead.id} />
              <ul className="mt-3 flex flex-col gap-2">
                {d.notes.map((n) => <li key={n.id} className="rounded-lg bg-surface-2 px-3 py-2 text-[13px]"><p className="whitespace-pre-wrap">{n.body}</p><p className="mt-1 text-[11.5px] text-faint">{n.author ?? "Team"} · {formatDateTime(n.created_at)}</p></li>)}
              </ul>
            </div>
          </Card>
          <Card>
            <CardHeader title="Escalate" description="Assigns the Super Admin with a high-priority task." />
            <div className="px-4 py-3"><EscalateForm leadId={lead.id} /></div>
          </Card>
        </div>
      </div>
    </>
  );
}
