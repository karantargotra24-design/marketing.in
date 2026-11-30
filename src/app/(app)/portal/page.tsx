import { redirect } from "next/navigation";
import { asUser } from "@/db/sql";
import { loadReport } from "@/db/report";
import { portalAllowed } from "@/db/portalAccess";
import { isStaff, requireUser } from "@/services/auth";
import { ReportView } from "@/ui/ReportView";
import { loadTraffic } from "@/services/traffic";
import { PrintButton } from "@/ui/PrintButton";
import { EmptyState, Card } from "@/ui/kit";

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
  return (
    <div className="mx-auto max-w-5xl">
      <div className="no-print mb-5 flex justify-end gap-1 text-[13px]">{[7, 30, 90].map((n) => <a key={n} href={`?days=${n}`} className={`rounded-lg px-2.5 py-1.5 ${n === days ? "bg-ink text-surface" : "text-muted hover:bg-surface-2"}`}>{n}d</a>)}<span className="mx-2" /><PrintButton /></div>
      <ReportView d={d} traffic={await loadTraffic(clientId, days)} showTrafficErrors={false} />
    </div>
  );
}
