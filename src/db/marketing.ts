import "server-only";
import type { Tx } from "./sql";
import type { CampaignStats } from "@/services/recommendations";

export async function campaignStats(tx: Tx, clientId: string | null, days: number) {
  return tx<(CampaignStats & { client_id: string; client_name: string; objective: string | null; daily_budget: number | null })[]>`
    select c.id, c.name, c.platform, c.status, c.objective, c.daily_budget, c.client_id, cl.name as client_name,
      coalesce(sum(m.spend), 0) as spend, coalesce(sum(m.impressions), 0)::bigint as impressions, coalesce(sum(m.clicks), 0)::bigint as clicks,
      coalesce(sum(m.leads), 0)::int as leads, coalesce(sum(m.conversions), 0)::int as conversions, coalesce(sum(m.revenue), 0) as revenue
    from agency.campaigns c join agency.clients cl on cl.id = c.client_id
    left join agency.campaign_metrics m on m.campaign_id = c.id and m.date > current_date - ${days}::int
    where (${clientId}::uuid is null or c.client_id = ${clientId})
    group by c.id, cl.name order by spend desc, c.name`;
}

export async function upsertCampaign(tx: Tx, agencyId: string, clientId: string, platform: string, name: string) {
  const [r] = await tx<{ id: string }[]>`
    insert into agency.campaigns (agency_id, client_id, platform, name) values (${agencyId}, ${clientId}, ${platform}, ${name})
    on conflict (client_id, platform, name) do update set updated_at = now() returning id`;
  return r.id;
}

export async function upsertMetric(tx: Tx, agencyId: string, clientId: string, campaignId: string, m: { date: string; spend: number; impressions: number; clicks: number; leads: number; conversions: number; revenue: number }) {
  await tx`insert into agency.campaign_metrics (agency_id, client_id, campaign_id, date, spend, impressions, clicks, leads, conversions, revenue)
    values (${agencyId}, ${clientId}, ${campaignId}, ${m.date}, ${m.spend}, ${m.impressions}, ${m.clicks}, ${m.leads}, ${m.conversions}, ${m.revenue})
    on conflict (campaign_id, date) do update set spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks,
      leads = excluded.leads, conversions = excluded.conversions, revenue = excluded.revenue`;
}
