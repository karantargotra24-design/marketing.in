import { redirect } from "next/navigation";
import { asSystem } from "@/db/sql";
import { isStaff, requireUser } from "@/services/auth";
import { portalContext } from "@/services/entitlements";
import { relativeTime } from "@/lib/format";
import { FeatureLocked } from "@/ui/access";
import { Card, EmptyState, PageHeader, ScoreBadge, SOURCE_LABELS, StageBadge } from "@/ui/kit";

export const metadata = { title: "Your leads" };

/** Read-only lead list for the client's own business. Gated by the plan's "Lead list" module; scoped to the login's client on the server. */
export default async function PortalLeads({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await requireUser();
  if (isStaff(u)) redirect("/leads");
  const ctx = await portalContext(u);
  if (!ctx) redirect("/portal");
  if (!ctx.access.features.leads) return <><PageHeader title="Your leads" /><FeatureLocked feature="leads" access={ctx.access} /></>;
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const leads = await asSystem((tx) => tx<{ id: string; name: string; phone: string | null; source: string; interest: string | null; score: number; created_at: Date; stage_label: string | null; stage_kind: string | null }[]>`
    select l.id, l.name, l.phone, l.source, l.interest, l.score, l.created_at, s.label as stage_label, s.kind as stage_kind
      from agency.leads l left join agency.pipeline_stages s on s.id = l.stage_id
     where l.client_id = ${ctx.clientId} ${q ? tx`and (l.name ilike ${like} or l.phone ilike ${like})` : tx``}
     order by l.created_at desc limit 200`);
  return (
    <>
      <PageHeader title="Your leads" description="Every enquiry your agency is handling for you, with its current stage. Newest first." />
      <form className="mb-3"><input name="q" defaultValue={q} placeholder="Search by name or phone" aria-label="Search leads" className="input h-9 max-w-sm" /></form>
      <Card className="overflow-hidden">
        {leads.length === 0 ? <EmptyState title={q ? "No matching leads" : "No leads yet"} /> : (
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Name</th><th>Stage</th><th>Score</th><th>Source</th><th className="text-right">Received</th></tr></thead>
            <tbody>{leads.map((l) => (
              <tr key={l.id}><td><div className="font-medium">{l.name}</div><div className="text-[12px] text-muted">{[l.phone, l.interest].filter(Boolean).join(" · ")}</div></td>
                <td><StageBadge label={l.stage_label} kind={l.stage_kind} /></td><td><ScoreBadge score={l.score} /></td>
                <td className="text-[12.5px]">{SOURCE_LABELS[l.source] ?? l.source}</td><td className="text-right text-[12px] text-muted">{relativeTime(l.created_at)}</td></tr>))}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
