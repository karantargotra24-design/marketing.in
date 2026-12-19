import { redirect } from "next/navigation";
import { asUser } from "@/db/sql";
import { loadReport } from "@/db/report";
import { portalContext } from "@/services/entitlements";
import { AccessBanner, FeatureLocked } from "@/ui/access";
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
  const ctx = await portalContext(u);
  if (!ctx) return <Card><EmptyState title="No workspace linked" description="Ask your agency to link this login to your business." /></Card>;
  const { clientId, access } = ctx;
  const f = access.features;
  if (!f.reports && !f.appointments) return <div className="mx-auto max-w-5xl"><AccessBanner access={access} /><FeatureLocked feature="reports" access={access} /></div>;
  const d = f.reports ? await asUser(u.userId, (tx) => loadReport(tx, clientId, days, false)) : null;
  // Clients see only time, type, title and location (no internal notes or staff names). RLS limits rows to their own client.
  const appts = !f.appointments ? [] : await asUser(u.userId, (tx) => tx<{ id: string; title: string; kind: AppointmentKind; starts_at: Date; location: string | null }[]>`
    select id, title, kind, starts_at, location from agency.appointments
     where client_id = ${clientId!} and status = 'scheduled' and starts_at >= now() and starts_at < now() + interval '30 days' order by starts_at limit 20`);
  return (
    <div className="mx-auto max-w-5xl">
      <AccessBanner access={access} />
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
      {d ? <ReportView d={d} traffic={f.traffic ? await loadTraffic(clientId, days) : null} showTrafficErrors={false} /> : <FeatureLocked feature="reports" access={access} />}
    </div>
  );
}
