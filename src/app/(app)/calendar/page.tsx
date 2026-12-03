import Link from "next/link";
import { asUser } from "@/db/sql";
import { listStaff } from "@/db/crm";
import { isAdmin, requireStaff } from "@/services/auth";
import { isoDay } from "@/lib/format";
import { APPOINTMENT_KINDS, APPOINTMENT_STATUS, type AppointmentKind, type AppointmentStatus } from "@/lib/appointments";
import { Badge, Card, EmptyState, PageHeader } from "@/ui/kit";
import { AppointmentModal } from "./AppointmentForms";
import { deleteAppointmentAction, setAppointmentStatusAction } from "./actions";

export const metadata = { title: "Calendar" };

type Row = { id: string; title: string; kind: AppointmentKind; status: AppointmentStatus; starts_at: Date; ends_at: Date; location: string | null;
  lead_id: string | null; lead_name: string | null; client_name: string; assignee: string | null; notes: string | null };
const TONE: Record<AppointmentStatus, "info" | "good" | "neutral" | "warn"> = { scheduled: "info", completed: "good", cancelled: "neutral", no_show: "warn" };
const time = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(d);
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00+05:30`));

/** Agency calendar: appointments for the next 14 days (IST), grouped by day. Staff only; RLS-scoped to the agency. */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ from?: string; client?: string; mine?: string }> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : isoDay(new Date());
  const start = new Date(`${from}T00:00:00+05:30`), end = new Date(start.getTime() + 14 * 864e5);
  const client = sp.client && /^[0-9a-f-]{36}$/.test(sp.client) ? sp.client : null;
  const mine = sp.mine === "1";
  const d = await asUser(u.userId, async (tx) => ({
    rows: await tx<Row[]>`
      select a.id, a.title, a.kind, a.status, a.starts_at, a.ends_at, a.location, a.lead_id, l.name as lead_name, c.name as client_name, p.full_name as assignee, a.notes
        from agency.appointments a join agency.clients c on c.id = a.client_id
        left join agency.leads l on l.id = a.lead_id left join agency.profiles p on p.id = a.assignee_id
       where a.starts_at >= ${start} and a.starts_at < ${end}
         and (${client}::uuid is null or a.client_id = ${client}) and (${!mine} or a.assignee_id = ${u.userId})
       order by a.starts_at limit 500`,
    clients: await tx<{ id: string; name: string }[]>`select id, name from agency.clients where status <> 'archived' order by name`,
    leads: await tx<{ id: string; name: string; client: string }[]>`select l.id, l.name, c.name as client from agency.leads l join agency.clients c on c.id = l.client_id order by l.updated_at desc limit 300`,
    staff: (await listStaff(tx)).filter((s) => s.active).map((s) => ({ id: s.id, name: s.full_name })),
  }));
  const byDay = new Map<string, Row[]>();
  for (const r of d.rows) { const k = isoDay(new Date(r.starts_at)); byDay.set(k, [...(byDay.get(k) ?? []), r]); }
  const shift = (days: number) => isoDay(new Date(start.getTime() + days * 864e5));
  const q = (o: Record<string, string | null>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ from, client, mine: mine ? "1" : null, ...o })) if (v) p.set(k, v); return `/calendar?${p}`; };
  const admin = isAdmin(u);

  return (
    <>
      <PageHeader title="Calendar" description="Test drives, site visits, meetings and calls. Times are India time (IST)."
        actions={<AppointmentModal clients={d.clients} leads={d.leads} staff={d.staff} me={u.userId} />} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px]">
        <Link href={q({ from: shift(-14) })} className="rounded-lg px-2.5 py-1.5 text-muted hover:bg-surface-2">← Earlier</Link>
        <Link href={q({ from: isoDay(new Date()) })} className="rounded-lg px-2.5 py-1.5 text-muted hover:bg-surface-2">Today</Link>
        <Link href={q({ from: shift(14) })} className="rounded-lg px-2.5 py-1.5 text-muted hover:bg-surface-2">Later →</Link>
        <span className="mx-1 h-5 w-px bg-line" />
        <Link href={q({ mine: mine ? null : "1" })} className={`rounded-lg px-2.5 py-1.5 ${mine ? "bg-ink text-surface" : "text-muted hover:bg-surface-2"}`}>Only mine</Link>
        <form action="/calendar" className="ml-auto flex items-center gap-2">
          <input type="hidden" name="from" value={from} />{mine && <input type="hidden" name="mine" value="1" />}
          <label htmlFor="cal-client" className="sr-only">Client</label>
          <select id="cal-client" name="client" defaultValue={client ?? ""} className="input h-8 py-0 text-[13px]"><option value="">All clients</option>{d.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <button className="rounded-lg border border-line px-2.5 py-1 hover:bg-surface-2">Filter</button>
        </form>
      </div>
      {d.rows.length === 0 ? (
        <Card><EmptyState title="Nothing booked in these 14 days" description="Book test drives, site visits and meetings here or from a lead's page. They appear on the lead's timeline and in the client's portal." /></Card>
      ) : (
        <div className="flex flex-col gap-4">
          {[...byDay.entries()].map(([day, rows]) => (
            <section key={day}>
              <h2 className="mb-2 text-[13px] font-semibold text-muted">{dayLabel(day)}</h2>
              <Card className="overflow-hidden"><ul className="divide-y divide-line">
                {rows.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3" data-appointment={r.id} data-status={r.status}>
                    <div className="w-[92px] shrink-0 text-[13px] font-medium">{time(new Date(r.starts_at))}<span className="block text-[12px] font-normal text-faint">to {time(new Date(r.ends_at))}</span></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.title}</span><Badge tone="neutral">{APPOINTMENT_KINDS[r.kind]}</Badge><Badge tone={TONE[r.status]}>{APPOINTMENT_STATUS[r.status]}</Badge></div>
                      <p className="mt-0.5 text-[12.5px] text-muted">
                        {r.client_name}{r.lead_id && <> · <Link href={`/leads/${r.lead_id}`} className="underline">{r.lead_name}</Link></>}{r.assignee && <> · {r.assignee}</>}{r.location && <> · {r.location}</>}
                      </p>
                      {r.notes && <p className="mt-1 text-[12.5px] text-faint">{r.notes}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                      {(r.status === "scheduled" ? (["completed", "no_show", "cancelled"] as const) : (["scheduled"] as const)).map((s) => (
                        <form key={s} action={setAppointmentStatusAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value={s} />
                          <button className="rounded-md border border-line px-2 py-1 hover:bg-surface-2">{s === "scheduled" ? "Re-open" : s === "completed" ? "Done" : s === "no_show" ? "No-show" : "Cancel"}</button></form>
                      ))}
                      {admin && <form action={deleteAppointmentAction}><input type="hidden" name="id" value={r.id} /><button className="px-1 text-faint underline hover:text-bad">Delete</button></form>}
                    </div>
                  </li>
                ))}
              </ul></Card>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
