import Link from "next/link";
import { notFound } from "next/navigation";
import { asUser } from "@/db/sql";
import { getClient, getLead, listActivities, listCalls, listStaff, listStages, listTasks } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { aiConfigured } from "@/integrations/ai";
import { formatDateTime, formatINR, relativeTime } from "@/lib/format";
import { Avatar, Badge, Card, CardHeader, PageHeader, ScoreBadge, SOURCE_LABELS, cx } from "@/ui/kit";
import { ConfirmSubmit } from "@/ui/forms";
import { deleteLeadAction, moveStageAction } from "../actions";
import { AddTaskForm, AiQualifyButton, Composer, LeadEditForm, LogCallModal } from "./LeadPanels";
import { Engage, type Msg } from "./Engage";
import { emailConfigured, whatsappConfigured } from "@/services/messaging";
import { voiceConfigured } from "@/services/voice";
import { nowMs } from "@/lib/clock";
import { AppointmentModal } from "../../calendar/AppointmentForms";
import { APPOINTMENT_KINDS, APPOINTMENT_STATUS, type AppointmentKind, type AppointmentStatus } from "@/lib/appointments";

type Consent = { whatsapp_opt_in: boolean; whatsapp_opt_in_source: string | null; whatsapp_opted_out_at: string | null; last_inbound_whatsapp_at: string | null; email_opted_out_at: string | null; call_consent: boolean };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await asUser(u.userId, async (tx) => {
    const lead = await getLead(tx, id);
    if (!lead) return null;
    return { lead, client: await getClient(tx, lead.client_id), stages: await listStages(tx, lead.client_id), acts: await listActivities(tx, id),
      calls: await listCalls(tx, { leadId: id }), tasks: await listTasks(tx, { leadId: id }), staff: await listStaff(tx),
      consent: (await tx<Consent[]>`select whatsapp_opt_in, whatsapp_opt_in_source, whatsapp_opted_out_at::text, last_inbound_whatsapp_at::text, email_opted_out_at::text, call_consent from agency.leads where id = ${id}`)[0],
      messages: await tx<Msg[]>`select id, channel, direction, kind, template, body, status, error, created_at::text from agency.messages where lead_id = ${id} order by created_at desc limit 50`,
      agents: await tx<{ id: string; name: string; status: string }[]>`select id, name, status from agency.voice_agents where client_id = ${lead.client_id} order by name`,
      appts: await tx<{ id: string; title: string; kind: AppointmentKind; status: AppointmentStatus; starts_at: Date }[]>`
        select id, title, kind, status, starts_at from agency.appointments where lead_id = ${id} order by starts_at desc limit 20` };
  });
  if (!d) notFound();
  const { lead, client, stages, acts, calls, tasks } = d;
  const staff = d.staff.filter((s) => s.active).map((s) => ({ id: s.id, name: s.full_name || s.email || "Team member" }));
  const current = stages.findIndex((s) => s.id === lead.stage_id);

  return (
    <>
      <PageHeader back={{ href: "/leads", label: "Leads" }} title={lead.name}
        description={<><Link href={`/clients/${lead.client_id}`} className="hover:underline">{lead.client_name}</Link> · {SOURCE_LABELS[lead.source]} · added {relativeTime(lead.created_at)}</>}
        actions={<><AiQualifyButton leadId={lead.id} configured={aiConfigured()} /><LogCallModal leadId={lead.id} />
          {lead.phone && <a href={`https://wa.me/${lead.phone.replace(/\D/g, "").replace(/^(\d{10})$/, "91$1")}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-[38px] items-center rounded-lg bg-ink px-3.5 text-sm font-medium text-surface hover:opacity-90">Open WhatsApp</a>}</>} />

      <Card className="mb-4 p-1.5">
        <ol className="flex gap-1 overflow-x-auto">
          {stages.map((s, i) => (
            <li key={s.id} className="min-w-[120px] flex-1">
              <form action={moveStageAction}>
                <input type="hidden" name="id" value={lead.id} /><input type="hidden" name="stageId" value={s.id} />
                <button disabled={s.id === lead.stage_id} className={cx("h-9 w-full rounded-lg px-3 text-[13px] transition-colors",
                  s.id === lead.stage_id ? (s.kind === "won" ? "bg-good text-white" : s.kind === "lost" ? "bg-ink text-surface" : "bg-accent-fill font-medium text-white")
                    : i < current && s.kind === "open" ? "bg-accent-soft text-accent hover:opacity-80" : "text-muted hover:bg-surface-2 hover:text-ink")}>{s.label}</button>
              </form>
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card><CardHeader title="Details" description={client?.custom_fields.length ? `Includes ${client.custom_fields.length} custom field(s) for ${client.name}` : undefined} />
            <div className="p-5"><LeadEditForm lead={lead} staff={staff} fields={client?.custom_fields ?? []} /></div></Card>
          <div>
            <h2 className="mb-2 text-[14px] font-semibold">Timeline</h2>
            <Composer leadId={lead.id} />
            <ol className="mt-4 flex flex-col">
              {acts.map((a) => (
                <li key={a.id} className="relative flex gap-3 pb-5 pl-1 last:pb-0">
                  <span className={cx("mt-1.5 size-2 shrink-0 rounded-full ring-4 ring-bg", a.type === "ai" ? "bg-info" : a.type === "automation" ? "bg-accent" : a.type === "stage_change" ? "bg-ink" : "bg-line-strong")} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] text-muted"><Badge tone={a.type === "ai" ? "info" : a.type === "automation" ? "accent" : "neutral"}>{a.type.replace("_", " ")}</Badge>
                      <span className="ml-2">{a.actor_name ?? (a.actor_type === "agent" ? "AI agent" : a.actor_type === "system" ? "System" : "")} · {formatDateTime(a.created_at)}</span></p>
                    <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed">{a.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <aside className="flex flex-col gap-4">
          <Card id="engage" className="scroll-mt-20">
            <CardHeader title="Engage" description="WhatsApp, email and AI calls with consent checks" actions={<Link href={`/conversations/${lead.id}`} className="text-[12.5px] text-muted underline hover:text-ink">Open conversation</Link>} />
            <Engage leadId={lead.id} consent={d.consent} messages={d.messages} waReady={whatsappConfigured()} emailReady={emailConfigured()} voiceReady={voiceConfigured()} agents={d.agents} hasEmail={Boolean(lead.email)}
              windowOpen={Boolean(d.consent.last_inbound_whatsapp_at && nowMs() - new Date(d.consent.last_inbound_whatsapp_at).getTime() < 24 * 3600e3)} />
          </Card>
          <Card>
            <CardHeader title="Appointments" actions={<AppointmentModal staff={staff} me={u.userId} leadId={lead.id} leadName={lead.name} trigger="Book appointment" triggerVariant="secondary"
              defaultKind={/test.?drive|car|auto/i.test(`${client?.industry ?? ""} ${client?.pipeline_template ?? ""}`) ? "test_drive" : /real|estate|property/i.test(`${client?.industry ?? ""} ${client?.pipeline_template ?? ""}`) ? "site_visit" : "meeting"} />} />
            {d.appts.length === 0 ? <p className="px-5 py-4 text-[13px] text-faint">Nothing booked yet.</p> : (
              <ul className="divide-y divide-line text-[13px]">{d.appts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                  <span className="min-w-0"><span className="block truncate font-medium">{a.title}</span><span className="text-[12px] text-muted">{APPOINTMENT_KINDS[a.kind]} · {formatDateTime(a.starts_at)}</span></span>
                  <Badge tone={a.status === "scheduled" ? "info" : a.status === "completed" ? "good" : a.status === "no_show" ? "warn" : "neutral"}>{APPOINTMENT_STATUS[a.status]}</Badge>
                </li>))}</ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Lead score" actions={<ScoreBadge score={lead.score} />} />
            <ul className="flex flex-col gap-1.5 px-5 py-4 text-[13px]">
              {lead.score_reasons.map((r, i) => <li key={i} className="flex justify-between gap-3"><span className="text-muted">{r.label}</span><span className={cx("num", r.points < 0 ? "text-bad" : "text-ink")}>{r.points > 0 ? "+" : ""}{r.points}</span></li>)}
              <li className="mt-1 border-t border-line pt-2 text-[12px] text-faint">Rule-based and explainable. Recomputed on every change.</li>
            </ul>
          </Card>
          <Card>
            <CardHeader title="At a glance" />
            <dl className="grid grid-cols-[110px_1fr] gap-y-2 px-5 py-4 text-[13px]">
              <dt className="text-muted">Owner</dt><dd className="flex items-center gap-2">{lead.owner_name ? <><Avatar name={lead.owner_name} size={20} />{lead.owner_name}</> : <span className="text-faint">Unassigned</span>}</dd>
              <dt className="text-muted">Phone</dt><dd>{lead.phone ? <a href={`tel:${lead.phone}`} className="hover:underline">{lead.phone}</a> : "—"}</dd>
              <dt className="text-muted">Budget</dt><dd className="num">{formatINR(lead.budget)}</dd>
              <dt className="text-muted">Last contact</dt><dd>{relativeTime(lead.last_contacted_at)}</dd>
              <dt className="text-muted">Follow-up</dt><dd className={lead.next_follow_up_at && new Date(lead.next_follow_up_at) < new Date() ? "text-bad" : ""}>{lead.next_follow_up_at ? formatDateTime(lead.next_follow_up_at) : "—"}</dd>
              <dt className="text-muted">Tags</dt><dd className="flex flex-wrap gap-1">{lead.tags.length ? lead.tags.map((t) => <Badge key={t}>{t}</Badge>) : "—"}</dd>
            </dl>
          </Card>
          <Card>
            <CardHeader title="Tasks" />
            <ul className="divide-y divide-line text-[13px]">{tasks.map((t) => (
              <li key={t.id} className="flex justify-between gap-2 px-5 py-2.5"><span className={t.status === "done" ? "text-faint line-through" : ""}>{t.title}</span><span className="shrink-0 text-[12px] text-muted">{t.due_at ? relativeTime(t.due_at) : ""}</span></li>))}</ul>
            <AddTaskForm leadId={lead.id} staff={staff} me={u.userId} />
          </Card>
          <Card>
            <CardHeader title="Calls" description={`${calls.length} logged`} />
            <ul className="divide-y divide-line text-[13px]">
              {calls.length === 0 && <li className="px-5 py-4 text-muted">No calls logged yet.</li>}
              {calls.map((c) => <li key={c.id} className="px-5 py-2.5"><div className="flex justify-between"><span>{c.direction} · {c.status.replace("_", " ")}</span><span className="text-[12px] text-muted">{relativeTime(c.created_at)}</span></div>{c.outcome && <Badge tone={c.outcome === "booked" || c.outcome === "interested" ? "good" : "neutral"}>{c.outcome.replace("_", " ")}</Badge>}</li>)}
            </ul>
          </Card>
          <form action={deleteLeadAction} className="flex justify-end"><input type="hidden" name="id" value={lead.id} /><ConfirmSubmit message="Delete this lead and its history? This cannot be undone.">Delete lead</ConfirmSubmit></form>
        </aside>
      </div>
    </>
  );
}
