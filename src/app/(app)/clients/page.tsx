import Link from "next/link";
import { Briefcase } from "lucide-react";
import { asUser } from "@/db/sql";
import { listClients } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { PIPELINES } from "@/services/pipelines";
import { formatINRCompact } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/ui/kit";
import { NewClientModal } from "./ClientForms";

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const u = await requireStaff();
  const { new: openNew } = await searchParams;
  const clients = await asUser(u.userId, (tx) => listClients(tx));
  return (
    <>
      <PageHeader title="Clients" description="One workspace per business: its own pipeline, leads, campaigns, automations and report." actions={<NewClientModal defaultOpen={openNew === "1"} />} />
      {clients.length === 0 ? (
        <Card><EmptyState icon={<Briefcase className="size-5" />} title="No clients yet" description="Add your first client to start capturing leads into its pipeline." /></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {clients.map((c) => (
            <Link key={c.id} href={`/clients/${c.id}`} className="group rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow)] transition-colors hover:border-line-strong">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-display text-[15px] font-bold group-hover:underline">{c.name}</p>
                  <p className="mt-0.5 truncate text-[12.5px] text-muted">{[c.industry, c.city].filter(Boolean).join(" · ") || "No details yet"}</p>
                </div>
                <Badge tone={c.status === "active" ? "good" : "neutral"}>{c.status}</Badge>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3 text-[12px]">
                <div><dt className="text-muted">Leads</dt><dd className="num mt-0.5 text-[15px] font-semibold">{c.lead_count}</dd></div>
                <div><dt className="text-muted">Open</dt><dd className="num mt-0.5 text-[15px] font-semibold">{c.open_leads}</dd></div>
                <div><dt className="text-muted">Budget/mo</dt><dd className="num mt-0.5 text-[15px] font-semibold">{formatINRCompact(c.monthly_budget)}</dd></div>
              </dl>
              <p className="mt-3 text-[12px] text-faint">{PIPELINES[c.pipeline_template]?.label} pipeline</p>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
