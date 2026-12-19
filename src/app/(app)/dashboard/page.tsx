import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Plus } from "lucide-react";
import { asUser } from "@/db/sql";
import { clientPerformance, opsHealth, overview, recentActivity } from "@/db/dashboard";
import { listTasks } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { formatINR, formatINRCompact, formatPct, relativeTime } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, LinkButton, Notice, PageHeader, SOURCE_LABELS, Stat } from "@/ui/kit";
import { BarList, Funnel, TrendChart } from "@/ui/charts";

export const metadata = { title: "Dashboard" };

function Delta({ now, prev }: { now: number; prev: number }) {
  if (!prev) return <span className="text-faint">no data for previous 30 days</span>;
  const d = (now - prev) / prev;
  const Up = d >= 0 ? ArrowUpRight : ArrowDownRight;
  return <span className="inline-flex items-center gap-0.5"><Up className="size-3.5" />{formatPct(Math.abs(d), 0)} vs previous 30 days</span>;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const u = await requireStaff();
  const { error } = await searchParams;
  // Independent read-only panels, each in its own RLS transaction on its own pooled connection, all at once:
  // the page waits for the slowest one instead of the sum (the database is far from the app servers).
  const [o, clients, activity, ops, tasks] = await Promise.all([
    asUser(u.userId, (tx) => overview(tx, null)), asUser(u.userId, (tx) => clientPerformance(tx)), asUser(u.userId, (tx) => recentActivity(tx)),
    asUser(u.userId, (tx) => opsHealth(tx)), asUser(u.userId, (tx) => listTasks(tx, { status: "open", limit: 6 })),
  ]);
  const cpl = o.m.ad_leads ? o.m.spend / o.m.ad_leads : null;
  const conv = o.k.leads_now ? o.k.won_now / o.k.leads_now : null;
  const hasAny = clients.length > 0;

  return (
    <>
      <PageHeader title={`Good ${greeting()}, ${u.fullName.split(" ")[0] || "there"}`} description={`${u.agencyName} · last 30 days across all client workspaces`}
        actions={<><LinkButton href="/leads?new=1" variant="primary"><Plus className="size-4" />Add lead</LinkButton><LinkButton href="/reports">Reports</LinkButton></>} />
      {error && <div className="mb-5"><Notice tone="bad">{error}</Notice></div>}
      {!hasAny && (
        <Card className="mb-6"><EmptyState title="Set up your first client workspace" description="Each client gets its own pipeline, lead webhook, campaigns and report. Start by adding one."
          action={<LinkButton href="/clients?new=1" variant="primary">Add client</LinkButton>} /></Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="New leads" value={o.k.leads_now} sub={<Delta now={o.k.leads_now} prev={o.k.leads_prev} />} href="/leads" />
        <Stat label="Converted" value={o.k.won_now} sub={conv != null ? `${formatPct(conv)} of new leads` : "—"} />
        <Stat label="Open pipeline" value={formatINRCompact(o.k.pipeline_value)} sub={`${o.k.open_leads} open · ${o.k.hot} hot`} href="/leads?grade=hot" />
        <Stat label="Ad spend" value={formatINRCompact(o.m.spend)} sub={cpl ? `CPL ${formatINR(cpl)} · ${o.m.ad_leads} ad leads` : "Import campaign data to see CPL"} href="/marketing" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Leads per day" description="All sources, IST" />
          <div className="px-3 pb-3 pt-4"><TrendChart points={o.leadsDaily} label="Leads per day, last 30 days" /></div>
        </Card>
        <Card>
          <CardHeader title="Lead sources" description="New leads, 30 days" />
          <div className="px-5 py-4"><BarList items={o.bySource.map((s) => ({ label: SOURCE_LABELS[s.source] ?? s.source, value: s.n }))} empty="No leads in the last 30 days" /></div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Pipeline" description="Leads by stage, all clients" />
          <div className="px-5 py-4"><Funnel stages={o.funnel} /></div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Ad spend per day" description="From imported or synced campaign metrics" actions={<LinkButton href="/marketing" size="sm">Campaigns</LinkButton>} />
          <div className="px-3 pb-3 pt-4"><TrendChart points={o.spendDaily} format="inr" kind="columns" label="Ad spend per day, last 30 days" /></div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2 overflow-hidden">
          <CardHeader title="Clients" description="Performance by workspace, 30 days" actions={<LinkButton href="/clients" size="sm">All clients</LinkButton>} />
          {clients.length === 0 ? <EmptyState title="No clients yet" /> : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th>Client</th><th className="text-right">New leads</th><th className="text-right">Open</th><th className="text-right">Won</th><th className="text-right">Spend</th><th className="text-right">CPL</th></tr></thead>
                <tbody>{clients.map((c) => (
                  <tr key={c.id}>
                    <td><Link href={`/clients/${c.id}`} className="font-medium hover:underline">{c.name}</Link><div className="text-[12px] text-muted">{c.industry ?? "—"}</div></td>
                    <td className="num text-right">{c.leads}</td><td className="num text-right">{c.open}</td><td className="num text-right">{c.won}</td>
                    <td className="num text-right">{formatINRCompact(c.spend)}</td><td className="num text-right">{c.ad_leads ? formatINR(c.spend / c.ad_leads) : "—"}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Operations" description="Last 7 days" />
            <dl className="grid grid-cols-2 gap-px bg-line text-[13px]">
              {[
                ["Automation runs", ops.automations.runs, `${ops.automations.active} active`, "/automations"],
                ["Failed / partial", ops.automations.failed, "check run log", "/automations/runs"],
                ["Open tasks", ops.tasks.open, `${ops.tasks.overdue} overdue`, "/tasks"],
                ["Your AI replies", ops.ai.msgs, `${ops.ai.tokens.toLocaleString("en-IN")} tokens`, "/ai"],
              ].map(([l, v, s, href]) => (
                <Link key={l as string} href={href as string} className="bg-surface px-4 py-3 hover:bg-surface-2">
                  <dt className="text-muted">{l}</dt><dd className="num mt-1 font-display text-[20px] font-bold">{v}</dd><dd className="text-[12px] text-faint">{s}</dd>
                </Link>
              ))}
            </dl>
          </Card>
          <Card>
            <CardHeader title="Up next" actions={<LinkButton href="/tasks" size="sm">Tasks</LinkButton>} />
            <ul className="divide-y divide-line">
              {tasks.length === 0 && <li className="px-5 py-6 text-center text-[13px] text-muted">No open tasks</li>}
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px]">
                  <span className="min-w-0 truncate">{t.lead_id ? <Link href={`/leads/${t.lead_id}`} className="hover:underline">{t.title}</Link> : t.title}</span>
                  <span className={`shrink-0 text-[12px] ${t.due_at && new Date(t.due_at) < new Date() ? "text-bad" : "text-muted"}`}>{t.due_at ? relativeTime(t.due_at) : "no due date"}</span>
                </li>))}
            </ul>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader title="Recent activity" />
        <ul className="divide-y divide-line">
          {activity.length === 0 && <li className="px-5 py-6 text-center text-[13px] text-muted">Activity on leads shows up here.</li>}
          {activity.map((a) => (
            <li key={a.id} className="flex items-start gap-3 px-5 py-3 text-[13px]">
              <Badge tone={a.type === "ai" ? "info" : a.type === "automation" ? "accent" : "neutral"}>{a.type.replace("_", " ")}</Badge>
              <div className="min-w-0 flex-1">
                <p className="truncate"><Link href={`/leads/${a.lead_id}`} className="font-medium hover:underline">{a.lead_name}</Link> <span className="text-muted">· {a.client_name}</span></p>
                <p className="line-clamp-1 text-muted">{a.body}</p>
              </div>
              <span className="shrink-0 text-[12px] text-faint">{relativeTime(a.created_at)}</span>
            </li>))}
        </ul>
      </Card>
    </>
  );
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}
