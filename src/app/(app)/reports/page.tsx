import Link from "next/link";
import { FileBarChart } from "lucide-react";
import { asUser } from "@/db/sql";
import { clientPerformance } from "@/db/dashboard";
import { requireStaff } from "@/services/auth";
import { formatINRCompact } from "@/lib/format";
import { Card, EmptyState, PageHeader } from "@/ui/kit";

export const metadata = { title: "Reports" };
export default async function ReportsPage() {
  const u = await requireStaff();
  const clients = await asUser(u.userId, (tx) => clientPerformance(tx));
  return (
    <>
      <PageHeader title="Client reports" description="White-label performance reports generated live from the CRM and campaign data. Print or save as PDF; clients with a portal login see the same report." />
      {clients.length === 0 ? <Card><EmptyState icon={<FileBarChart className="size-5" />} title="No clients yet" /></Card> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => (
            <Card key={c.id} className="p-4">
              <p className="font-display text-[15px] font-bold">{c.name}</p>
              <p className="mt-0.5 text-[12.5px] text-muted">Last 30 days: {c.leads} leads · {c.won} won · {formatINRCompact(c.spend)} spend</p>
              <div className="mt-3 flex gap-2 text-[13px]">{[7, 30, 90].map((dd) => <Link key={dd} href={`/reports/${c.id}?days=${dd}`} className="rounded-lg border border-line px-2.5 py-1 hover:bg-surface-2">{dd} days</Link>)}</div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
