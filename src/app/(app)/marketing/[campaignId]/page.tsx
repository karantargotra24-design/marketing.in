import { notFound } from "next/navigation";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { campaignKpis } from "@/services/recommendations";
import { formatDateTime, formatINR, formatNum, formatPct } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/ui/kit";

type Row = { external_id: string; parent_external_id: string | null; name: string; spend: number; impressions: number; clicks: number; leads: number; revenue: number };

export default async function CampaignDrilldown({ params, searchParams }: { params: Promise<{ campaignId: string }>; searchParams: Promise<{ days?: string }> }) {
  const u = await requireStaff();
  const { campaignId } = await params;
  const days = [7, 14, 30, 90].includes(Number((await searchParams).days)) ? Number((await searchParams).days) : 30;
  if (!/^[0-9a-f-]{36}$/.test(campaignId)) notFound();
  const d = await asUser(u.userId, async (tx) => {
    const [c] = await tx<{ name: string; platform: string; client_name: string; external_id: string | null; last_synced_at: Date | null }[]>`
      select c.name, c.platform, cl.name as client_name, c.external_id, c.last_synced_at from agency.campaigns c join agency.clients cl on cl.id = c.client_id where c.id = ${campaignId}`;
    if (!c) return null;
    const rows = (level: string) => tx<Row[]>`select external_id, max(parent_external_id) as parent_external_id, max(name) as name, sum(spend) as spend, sum(impressions)::bigint as impressions,
        sum(clicks)::bigint as clicks, sum(leads)::int as leads, sum(revenue) as revenue
      from agency.ad_insights where campaign_id = ${campaignId} and level = ${level} and date > current_date - ${days}::int group by external_id order by sum(spend) desc`;
    return { c, adsets: await rows("adset"), ads: await rows("ad") };
  });
  if (!d) notFound();
  return (
    <>
      <PageHeader back={{ href: "/marketing", label: "Campaigns" }} title={d.c.name} description={<>{d.c.client_name} · <Badge>{d.c.platform}</Badge> · {d.c.last_synced_at ? `last synced ${formatDateTime(d.c.last_synced_at)}` : "CSV/manual data (not synced)"} · last {days} days</>} />
      <Card className="mb-4 overflow-hidden"><CardHeader title="Ad sets / ad groups" /><Table rows={d.adsets} label="Ad set" /></Card>
      <Card className="overflow-hidden"><CardHeader title="Ads" /><Table rows={d.ads} label="Ad" /></Card>
    </>
  );
}

function Table({ rows, label }: { rows: Row[]; label: string }) {
  return rows.length === 0 ? <EmptyState title={`No ${label} data`} description="Ad-set and ad level data comes from the Meta / Google API sync. CSV imports are campaign-level only." /> : (
    <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>{label}</th><th className="text-right">Spend</th><th className="text-right">Impr.</th><th className="text-right">CTR</th><th className="text-right">Leads</th><th className="text-right">CPL</th><th className="text-right">ROAS</th></tr></thead>
      <tbody>{rows.map((r) => { const k = campaignKpis(r); return (
        <tr key={r.external_id}><td className="max-w-[320px] truncate">{r.name}</td><td className="num text-right">{formatINR(r.spend)}</td><td className="num text-right">{formatNum(r.impressions)}</td>
          <td className="num text-right">{formatPct(k.ctr, 2)}</td><td className="num text-right">{r.leads}</td><td className="num text-right">{k.cpl ? formatINR(k.cpl) : "—"}</td><td className="num text-right">{k.roas ? `${k.roas.toFixed(2)}x` : "—"}</td></tr>); })}</tbody></table></div>
  );
}
