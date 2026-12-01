import Link from "next/link";
import { Download, Users } from "lucide-react";
import { asUser } from "@/db/sql";
import { listClients, listLeads, listStaff, listStages } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { formatINRCompact, relativeTime } from "@/lib/format";
import { AutoSubmitSelect } from "@/ui/forms";
import { Avatar, Card, EmptyState, LinkButton, PageHeader, ScoreBadge, SOURCE_LABELS, StageBadge, btn, cx } from "@/ui/kit";
import { Board } from "./Board";
import { ImportLeadsModal, NewLeadModal } from "./LeadForms";

export const metadata = { title: "Leads" };
type SP = { client?: string; stage?: string; owner?: string; source?: string; grade?: string; q?: string; due?: string; view?: string; new?: string };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const uuidOk = (v?: string) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);
  const d = await asUser(u.userId, async (tx) => {
    const clients = await listClients(tx);
    const clientId = uuidOk(sp.client) ?? (sp.view === "board" && clients.length === 1 ? clients[0].id : undefined);
    const stages = clientId ? await listStages(tx, clientId) : [];
    const leads = await listLeads(tx, { clientId, stageId: uuidOk(sp.stage), ownerId: sp.owner === "none" ? "none" : uuidOk(sp.owner), source: sp.source || undefined,
      grade: sp.grade, q: sp.q?.slice(0, 80), due: sp.due, limit: sp.view === "board" ? 1000 : 300 });
    return { clients, clientId, stages, leads, staff: await listStaff(tx) };
  });
  const view = sp.view === "board" ? "board" : "table";
  const qs = (patch: Partial<SP>) => { const p = new URLSearchParams(Object.entries({ ...sp, ...patch, new: undefined }).filter(([, v]) => v) as [string, string][]); return `/leads?${p}`; };
  const exportQs = new URLSearchParams(Object.entries({ client: d.clientId, stage: sp.stage, owner: sp.owner, source: sp.source, grade: sp.grade, q: sp.q, due: sp.due }).filter(([, v]) => v) as [string, string][]);
  const clientOpts = d.clients.map((c) => ({ id: c.id, name: c.name }));
  const staffOpts = d.staff.filter((s) => s.active).map((s) => ({ id: s.id, name: s.full_name || s.email || "Team member" }));

  return (
    <>
      <PageHeader title="Leads" description="Every enquiry across client workspaces, scored and routed. Search, filter, or drag between stages on the board."
        actions={<>
          <a href={`/api/leads/export?${exportQs}`} className={btn("secondary")}><Download className="size-4" />Export</a>
          <ImportLeadsModal clients={clientOpts} defaultClient={d.clientId} />
          <NewLeadModal clients={clientOpts} staff={staffOpts} defaultClient={d.clientId} defaultOpen={sp.new === "1"} />
        </>} />

      <form className="mb-4 flex flex-wrap items-center gap-2" action="/leads">
        <input type="hidden" name="view" value={view} />
        <input name="q" defaultValue={sp.q} placeholder="Search…" aria-label="Search" className="input h-9 w-48" />
        <AutoSubmitSelect name="client" defaultValue={d.clientId ?? ""} aria-label="Client" className="input h-9 w-44"><option value="">All clients</option>{clientOpts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</AutoSubmitSelect>
        {d.stages.length > 0 && view === "table" && <AutoSubmitSelect name="stage" defaultValue={sp.stage ?? ""} aria-label="Stage" className="input h-9 w-36"><option value="">All stages</option>{d.stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</AutoSubmitSelect>}
        <AutoSubmitSelect name="grade" defaultValue={sp.grade ?? ""} aria-label="Score" className="input h-9 w-32"><option value="">Any score</option><option value="hot">Hot (70+)</option><option value="warm">Warm</option><option value="cold">Cold</option></AutoSubmitSelect>
        <AutoSubmitSelect name="source" defaultValue={sp.source ?? ""} aria-label="Source" className="input h-9 w-36"><option value="">All sources</option>{Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="owner" defaultValue={sp.owner ?? ""} aria-label="Owner" className="input h-9 w-40"><option value="">Any owner</option><option value="none">Unassigned</option>{staffOpts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="due" defaultValue={sp.due ?? ""} aria-label="Follow-up" className="input h-9 w-40"><option value="">Any follow-up</option><option value="overdue">Overdue follow-up</option><option value="today">Due by today</option></AutoSubmitSelect>
        <div className="ml-auto flex rounded-lg border border-line-strong p-0.5">
          {(["table", "board"] as const).map((v) => <Link key={v} href={qs({ view: v === "table" ? undefined : v })} className={cx("rounded-md px-3 py-1 text-[13px] capitalize", view === v ? "bg-ink text-surface" : "text-muted hover:text-ink")}>{v}</Link>)}
        </div>
      </form>

      {view === "board" ? (
        !d.clientId ? <Card><EmptyState title="Choose a client to open its pipeline board" description="Each client has its own stages (for example, dealerships use Test drive → Booked)." /></Card>
          : <Board stages={d.stages} leads={d.leads} />
      ) : (
        <Card className="overflow-hidden">
          {d.leads.length === 0 ? (
            <EmptyState icon={<Users className="size-5" />} title={Object.values(sp).some(Boolean) ? "No leads match these filters" : "No leads yet"}
              description="Add a lead, import a CSV, or connect a client's lead webhook." action={Object.values(sp).some(Boolean) ? <LinkButton href="/leads" size="sm">Clear filters</LinkButton> : undefined} />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Lead</th><th className="hidden xl:table-cell">Client</th><th>Stage</th><th className="hidden sm:table-cell">Score</th><th className="hidden lg:table-cell">Source</th><th className="hidden md:table-cell">Owner</th><th className="hidden xl:table-cell text-right">Value</th><th className="hidden lg:table-cell">Follow-up</th><th className="hidden 2xl:table-cell text-right">Added</th></tr></thead>
                <tbody>{d.leads.map((l) => (
                  <tr key={l.id}>
                    <td className="max-w-[260px]"><Link href={`/leads/${l.id}`} className="font-medium hover:underline">{l.name}</Link><div className="truncate text-[12px] text-muted">{l.phone ?? l.email ?? "—"}{l.interest ? ` · ${l.interest}` : ""}</div><div className="truncate text-[12px] text-faint xl:hidden">{l.client_name}</div><div className="mt-1 sm:hidden"><ScoreBadge score={l.score} /></div></td>
                    <td className="hidden max-w-[180px] truncate text-muted xl:table-cell">{l.client_name}</td>
                    <td><StageBadge label={l.stage_label} kind={l.stage_kind} /></td>
                    <td className="hidden sm:table-cell"><ScoreBadge score={l.score} /></td>
                    <td className="hidden text-muted lg:table-cell">{SOURCE_LABELS[l.source] ?? l.source}</td>
                    <td className="hidden whitespace-nowrap md:table-cell">{l.owner_name ? <span className="flex items-center gap-2"><Avatar name={l.owner_name} size={22} />{l.owner_name}</span> : <span className="text-faint">Unassigned</span>}</td>
                    <td className="num hidden text-right xl:table-cell">{formatINRCompact(l.value ?? l.budget)}</td>
                    <td className={`hidden whitespace-nowrap lg:table-cell ${l.stage_kind === "open" && l.next_follow_up_at && new Date(l.next_follow_up_at) < new Date() ? "text-bad" : "text-muted"}`}>{l.next_follow_up_at ? relativeTime(l.next_follow_up_at) : "—"}</td>
                    <td className="hidden whitespace-nowrap text-right text-[12px] text-muted 2xl:table-cell">{relativeTime(l.created_at)}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
          )}
          {d.leads.length >= 300 && <p className="border-t border-line px-4 py-2.5 text-[12px] text-muted">Showing the latest 300. Use filters or Export for the full list.</p>}
        </Card>
      )}
    </>
  );
}
