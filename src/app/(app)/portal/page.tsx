import { redirect } from "next/navigation";
import { asUser } from "@/db/sql";
import { loadReport } from "@/db/report";
import { portalAllowed } from "@/db/portalAccess";
import { isStaff, requireUser } from "@/services/auth";
import { ReportView } from "@/ui/ReportView";
import { loadTraffic } from "@/services/traffic";
import { PrintButton } from "@/ui/PrintButton";
import { EmptyState, Card, CardHeader } from "@/ui/kit";
import { formatDateTime } from "@/lib/format";
import { APPOINTMENT_KINDS, type AppointmentKind } from "@/lib/appointments";

export const metadata = { title: "Your dashboard" };
export default async function Portal({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const u = await requireUser();
  if (isStaff(u)) redirect("/dashboard");
  const days = [7, 30, 90].includes(Number((await searchParams).days)) ? Number((await searchParams).days) : 30;
  const clientId = u.clientIds[0];
  const gate = clientId ? await asUser(u.userId, (tx) => portalAllowed(tx, clientId)) : true;
  if (!gate) return <Card><EmptyState title="Your subscription needs attention" description="Reports are paused until your retainer subscription is active. Open Billing to complete payment, or contact your agency." action={<a href="/portal/billing" className="underline">Go to billing</a>} /></Card>;
  const d = clientId ? await asUser(u.userId, (tx) => loadReport(tx, clientId, days, false)) : null;
  if (!d) return <Card><EmptyState title="No workspace linked" description="Ask your agency to link this login to your business." /></Card>;
  // Clients see only time, type, title and location (no internal notes or staff names). RLS limits rows to their own client.
  const appts = await asUser(u.userId, (tx) => tx<{ id: string; title: string; kind: AppointmentKind; starts_at: Date; location: string | null }[]>`
    select id, title, kind, starts_at, location from agency.appointments
     where client_id = ${clientId!} and status = 'scheduled' and starts_at >= now() and starts_at < now() + interval '30 days' order by starts_at limit 20`);
  return (
    <div className="mx-auto max-w-5xl">
      <div className="no-print mb-5 flex justify-end gap-1 text-[13px]">{[7, 30, 90].map((n) => <a key={n} href={`?days=${n}`} className={`rounded-lg px-2.5 py-1.5 ${n === days ? "bg-ink text-surface" : "text-muted hover:bg-surface-2"}`}>{n}d</a>)}<span className="mx-2" /><PrintButton /></div>
      {appts.length > 0 && (
        <Card className="mb-4">
          <CardHeader title="Upcoming appointments" description="Next 30 days · India time" />
          <ul className="divide-y divide-line text-[13px]">{appts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
              <span><span className="font-medium">{a.title}</span> <span className="text-muted">· {APPOINTMENT_KINDS[a.kind]}{a.location ? ` · ${a.location}` : ""}</span></span>
              <span className="text-muted">{formatDateTime(a.starts_at)}</span>
            </li>))}</ul>
        </Card>
      )}
      <ReportView d={d} traffic={await loadTraffic(clientId, days)} showTrafficErrors={false} />
    </div>
  );
}
