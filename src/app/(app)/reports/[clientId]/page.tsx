import Link from "next/link";
import { notFound } from "next/navigation";
import { asUser } from "@/db/sql";
import { loadReport } from "@/db/report";
import { requireStaff } from "@/services/auth";
import { ReportView } from "@/ui/ReportView";
import { loadTraffic } from "@/services/traffic";
import { PrintButton } from "@/ui/PrintButton";

export default async function ClientReport({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<{ days?: string }> }) {
  const u = await requireStaff();
  const { clientId } = await params;
  const days = [7, 14, 30, 90].includes(Number((await searchParams).days)) ? Number((await searchParams).days) : 30;
  if (!/^[0-9a-f-]{36}$/.test(clientId)) notFound();
  const d = await asUser(u.userId, (tx) => loadReport(tx, clientId, days, true));
  if (!d) notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-2">
        <Link href="/reports" className="text-[13px] text-muted hover:text-ink">← Reports</Link>
        <div className="flex items-center gap-1 text-[13px]">{[7, 30, 90].map((n) => <Link key={n} href={`?days=${n}`} className={`rounded-lg px-2.5 py-1.5 ${n === days ? "bg-ink text-surface" : "text-muted hover:bg-surface-2"}`}>{n}d</Link>)}<span className="mx-2" /><PrintButton /></div>
      </div>
      <ReportView d={d} traffic={await loadTraffic(clientId, days)} showTrafficErrors={true} />
    </div>
  );
}
