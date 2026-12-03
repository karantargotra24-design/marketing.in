import { campaignKpis, recommend, type CampaignStats } from "@/services/recommendations";
import { formatDate, formatINR, formatINRCompact, formatNum, formatPct } from "@/lib/format";
import { nowMs } from "@/lib/clock";
import { Badge, Card, CardHeader, SOURCE_LABELS, Stat } from "./kit";
import { BarList, Funnel, TrendChart } from "./charts";

export type ReportData = {
  client: { name: string; industry: string | null; city: string | null };
  agency: { name: string; footer: string | null };
  days: number;
  o: { k: { leads_now: number; leads_prev: number; won_now: number; open_leads: number; pipeline_value: number; hot: number };
    m: { spend: number; ad_leads: number; clicks: number; impressions: number; revenue: number; spend_prev: number };
    leadsDaily: { label: string; value: number }[]; bySource: { source: string; n: number }[]; funnel: { label: string; kind: string; count: number }[] };
  camps: CampaignStats[];
  posted: number;
  showRecommendations: boolean;
};

export type TrafficView = { data: { sessions: number; users: number; newUsers: number; engagementRate: number; channels: { label: string; value: number }[] } } | { note: string } | null;

export function ReportView({ d, traffic = null, showTrafficErrors = false }: { d: ReportData; traffic?: TrafficView; showTrafficErrors?: boolean }) {
  const { o } = d;
  const cpl = o.m.ad_leads ? o.m.spend / o.m.ad_leads : null;
  const roas = o.m.spend && o.m.revenue ? o.m.revenue / o.m.spend : null;
  const leadChange = o.k.leads_prev ? (o.k.leads_now - o.k.leads_prev) / o.k.leads_prev : null;
  const best = [...d.camps].filter((c) => c.leads >= 3).sort((a, b) => a.spend / a.leads - b.spend / b.leads)[0];
  const highlights = [
    leadChange != null ? `New leads ${leadChange >= 0 ? "up" : "down"} ${formatPct(Math.abs(leadChange), 0)} vs the previous ${d.days} days (${o.k.leads_now} vs ${o.k.leads_prev}).` : `${o.k.leads_now} new lead${o.k.leads_now === 1 ? "" : "s"} in the last ${d.days} days.`,
    o.k.won_now ? `${o.k.won_now} lead${o.k.won_now === 1 ? "" : "s"} converted; ${o.k.open_leads} still open in the pipeline (${o.k.hot} hot).` : `${o.k.open_leads} leads open in the pipeline (${o.k.hot} hot).`,
    o.m.spend ? `${formatINR(o.m.spend)} ad spend${cpl ? ` at ${formatINR(cpl)} per lead` : ""}${roas ? `, ${roas.toFixed(2)}x return on ad spend` : ""}.` : "",
    best ? `Best cost per lead: “${best.name}” at ${formatINR(best.spend / best.leads)}.` : "",
    d.posted ? `${d.posted} content piece${d.posted === 1 ? "" : "s"} posted.` : "",
  ].filter(Boolean);
  const recs = d.showRecommendations ? recommend(d.camps).slice(0, 5) : [];
  const end = new Date(nowMs()), start = new Date(nowMs() - (d.days - 1) * 864e5);

  return (
    <article className="print-page flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="text-[12.5px] font-medium text-accent">Performance report</p>
          <h1 className="mt-1 font-display text-[28px] font-bold tracking-[-0.02em]">{d.client.name}</h1>
          <p className="mt-1 text-[13.5px] text-muted">{formatDate(start)} – {formatDate(end)} · {[d.client.industry, d.client.city].filter(Boolean).join(" · ")}</p>
        </div>
        <p className="text-right text-[12.5px] text-muted">Prepared by <strong className="text-ink">{d.agency.name}</strong></p>
      </header>
      <Card className="p-5">
        <h2 className="mb-2 text-[14px] font-semibold">Summary</h2>
        <ul className="list-disc space-y-1 pl-5 text-[13.5px]">{highlights.map((h) => <li key={h}>{h}</li>)}</ul>
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="New leads" value={o.k.leads_now} sub={leadChange != null ? `${leadChange >= 0 ? "+" : "−"}${formatPct(Math.abs(leadChange), 0)} vs previous` : undefined} />
        <Stat label="Converted" value={o.k.won_now} sub={o.k.leads_now ? `${formatPct(o.k.won_now / o.k.leads_now)} of new leads` : undefined} />
        <Stat label="Ad spend" value={formatINRCompact(o.m.spend)} sub={cpl ? `CPL ${formatINR(cpl)}` : undefined} />
        <Stat label="Return on ad spend" value={roas ? `${roas.toFixed(2)}x` : "—"} sub={o.m.revenue ? `${formatINRCompact(o.m.revenue)} revenue tracked` : "Revenue not tracked"} />
      </div>
      {traffic && "data" in traffic && (
        <Card>
          <CardHeader title="Website traffic" description="Google Analytics 4" />
          <div className="grid gap-4 px-5 py-4 lg:grid-cols-3">
            <div className="grid grid-cols-2 gap-3 lg:col-span-2">
              <Stat label="Sessions" value={formatNum(traffic.data.sessions)} />
              <Stat label="Users" value={formatNum(traffic.data.users)} />
              <Stat label="New users" value={formatNum(traffic.data.newUsers)} />
              <Stat label="Engagement rate" value={formatPct(traffic.data.engagementRate, 0)} />
            </div>
            <div><p className="mb-2 text-[12.5px] font-medium text-muted">Sessions by channel</p><BarList items={traffic.data.channels} /></div>
          </div>
        </Card>
      )}
      {traffic && "note" in traffic && showTrafficErrors && <Card className="p-4 text-[13px] text-warn">Website traffic unavailable: {traffic.note}</Card>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader title="Leads per day" /><div className="px-3 pb-3 pt-4"><TrendChart points={o.leadsDaily} label="Leads per day" height={200} /></div></Card>
        <Card><CardHeader title="Lead sources" /><div className="px-5 py-4"><BarList items={o.bySource.map((s) => ({ label: SOURCE_LABELS[s.source] ?? s.source, value: s.n }))} /></div></Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card><CardHeader title="Sales pipeline" /><div className="px-5 py-4"><Funnel stages={o.funnel} /></div></Card>
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title="Campaigns" />
          {d.camps.length === 0 ? <p className="px-5 py-6 text-[13px] text-muted">No campaign data for this period.</p> : (
            <table className="tbl"><thead><tr><th>Campaign</th><th className="text-right">Spend</th><th className="text-right">Impr.</th><th className="text-right">CTR</th><th className="text-right">Leads</th><th className="text-right">CPL</th></tr></thead>
              <tbody>{d.camps.filter((c) => c.spend > 0).map((c) => { const k = campaignKpis(c); return (
                <tr key={c.id}><td className="max-w-[260px] truncate">{c.name} <Badge className="ml-1">{c.platform}</Badge></td><td className="num text-right">{formatINR(c.spend)}</td><td className="num text-right">{formatNum(c.impressions)}</td>
                  <td className="num text-right">{formatPct(k.ctr, 2)}</td><td className="num text-right">{c.leads}</td><td className="num text-right">{k.cpl ? formatINR(k.cpl) : "—"}</td></tr>); })}</tbody></table>
          )}
        </Card>
      </div>
      {recs.length > 0 && (
        <Card><CardHeader title="Next steps we recommend" description="Based on this period's numbers" />
          <ul className="divide-y divide-line">{recs.map((r, i) => <li key={i} className="px-5 py-3 text-[13px]"><span className="font-medium">{r.title}</span> — {r.campaign}: {r.detail} <span className="text-muted">{r.action}</span></li>)}</ul>
        </Card>
      )}
      <footer className="pt-2 text-center text-[12px] text-faint">{d.agency.footer || `${d.agency.name} · figures from the CRM and imported ad-platform reports`}</footer>
    </article>
  );
}
