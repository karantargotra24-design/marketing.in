import { Megaphone } from "lucide-react";
import { asUser } from "@/db/sql";
import { listClients } from "@/db/crm";
import { overview } from "@/db/dashboard";
import { campaignStats } from "@/db/marketing";
import { requireStaff } from "@/services/auth";
import { campaignKpis, recommend } from "@/services/recommendations";
import { hasEnv } from "@/lib/env";
import { formatINR, formatINRCompact, formatNum, formatPct } from "@/lib/format";
import { AutoSubmitSelect } from "@/ui/forms";
import { Badge, Card, CardHeader, EmptyState, Notice, PageHeader, Stat } from "@/ui/kit";
import { TrendChart } from "@/ui/charts";
import { AddMetricModal, ImportMetricsModal, NewCampaignModal } from "./MarketingForms";
import { setCampaignStatusAction } from "./actions";

export const metadata = { title: "Campaigns" };

export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ client?: string; days?: string }> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const clientId = sp.client && /^[0-9a-f-]{36}$/.test(sp.client) ? sp.client : null;
  const days = [7, 14, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const d = await asUser(u.userId, async (tx) => ({ clients: await listClients(tx), camps: await campaignStats(tx, clientId, days), o: await overview(tx, clientId, days) }));
  const t = d.camps.reduce((s, c) => ({ spend: s.spend + c.spend, impressions: s.impressions + c.impressions, clicks: s.clicks + c.clicks, leads: s.leads + c.leads, revenue: s.revenue + c.revenue }), { spend: 0, impressions: 0, clicks: 0, leads: 0, revenue: 0 });
  const k = campaignKpis(t);
  const recs = recommend(d.camps);
  const clientOpts = d.clients.map((c) => ({ id: c.id, name: c.name }));
  return (
    <>
      <PageHeader title="Marketing Command Center" description="Meta and Google campaign performance per client, with rule-based optimisation checks."
        actions={clientOpts.length ? <><ImportMetricsModal clients={clientOpts} defaultClient={clientId ?? undefined} /><NewCampaignModal clients={clientOpts} defaultClient={clientId ?? undefined} /></> : undefined} />
      {!hasEnv("META_ACCESS_TOKEN") && <div className="mb-4"><Notice tone="info">Data source: <strong>CSV import / manual entry</strong>. Automatic Meta and Google Ads sync requires API credentials (see Integrations). Nothing here changes your live ads.</Notice></div>}
      <form className="mb-4 flex flex-wrap gap-2" action="/marketing">
        <AutoSubmitSelect name="client" defaultValue={clientId ?? ""} aria-label="Client" className="input h-9 w-52"><option value="">All clients</option>{clientOpts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="days" defaultValue={String(days)} aria-label="Period" className="input h-9 w-36">{[7, 14, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</AutoSubmitSelect>
      </form>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Spend" value={formatINRCompact(t.spend)} />
        <Stat label="Leads" value={formatNum(t.leads)} sub={k.cpl ? `CPL ${formatINR(k.cpl)}` : "—"} />
        <Stat label="CTR" value={formatPct(k.ctr, 2)} sub={`${formatNum(t.clicks)} clicks`} />
        <Stat label="CPM" value={k.cpm ? formatINR(k.cpm) : "—"} sub={`${formatNum(t.impressions)} impressions`} />
        <Stat label="ROAS" value={k.roas ? `${k.roas.toFixed(2)}x` : "—"} sub={t.revenue ? `${formatINRCompact(t.revenue)} revenue` : "Add revenue to track"} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader title="Spend per day" /><div className="px-3 pb-3 pt-4"><TrendChart points={d.o.spendDaily} format="inr" kind="columns" label="Spend per day" /></div></Card>
        <Card className="self-start">
          <CardHeader title="Recommendations" description="Rule-based checks on this period. Review before acting." />
          {recs.length === 0 ? <p className="px-5 py-6 text-center text-[13px] text-muted">{d.camps.length ? "No issues found for this period." : "Import campaign data to get checks."}</p> : (
            <ul className="divide-y divide-line">{recs.slice(0, 8).map((r, i) => (
              <li key={i} className="px-5 py-3 text-[13px]">
                <div className="flex items-center gap-2"><Badge tone={r.severity === "high" ? "bad" : r.severity === "medium" ? "warn" : "good"}>{r.severity === "low" ? "opportunity" : r.severity}</Badge><span className="font-medium">{r.title}</span></div>
                <p className="mt-1 text-muted">{r.campaign}: {r.detail}</p><p className="mt-1">{r.action}</p>
              </li>))}</ul>
          )}
        </Card>
      </div>
      <Card className="mt-4 overflow-hidden">
        <CardHeader title="Campaigns" description={`Last ${days} days`} />
        {d.camps.length === 0 ? <EmptyState icon={<Megaphone className="size-5" />} title="No campaigns tracked yet" description="Import an Ads Manager CSV or add a campaign manually." /> : (
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th>Campaign</th><th>Platform</th><th>Status</th><th className="text-right">Spend</th><th className="text-right">Impr.</th><th className="text-right">CTR</th><th className="text-right">Leads</th><th className="text-right">CPL</th><th className="text-right">ROAS</th><th /></tr></thead>
            <tbody>{d.camps.map((c) => { const kk = campaignKpis(c); return (
              <tr key={c.id}>
                <td className="max-w-[280px]"><a href={`/marketing/${c.id}`} className="block truncate font-medium hover:underline">{c.name}</a><p className="text-[12px] text-muted">{c.client_name}{c.objective ? ` · ${c.objective}` : ""}</p></td>
                <td><Badge>{c.platform}</Badge></td>
                <td><form action={setCampaignStatusAction}><input type="hidden" name="id" value={c.id} /><AutoSubmitSelect name="status" defaultValue={c.status} aria-label="Status" className="input h-8 w-[100px] text-[12.5px]"><option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option><option value="draft">Draft</option></AutoSubmitSelect></form></td>
                <td className="num text-right">{formatINR(c.spend)}</td><td className="num text-right">{formatNum(c.impressions)}</td><td className="num text-right">{formatPct(kk.ctr, 2)}</td>
                <td className="num text-right">{c.leads}</td><td className="num text-right">{kk.cpl ? formatINR(kk.cpl) : "—"}</td><td className="num text-right">{kk.roas ? `${kk.roas.toFixed(2)}x` : "—"}</td>
                <td className="text-right"><AddMetricModal campaign={{ id: c.id, name: c.name }} /></td>
              </tr>); })}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
