/** Normalised ad-level daily row shared by Meta and Google. Pure functions: unit-tested. */
export type AdRow = { date: string; campaignId: string; campaignName: string; adsetId: string; adsetName: string; adId: string; adName: string;
  spend: number; impressions: number; clicks: number; leads: number; conversions: number; revenue: number };
type Agg = { externalId: string; parentExternalId: string | null; campaignExternalId: string; name: string; date: string;
  spend: number; impressions: number; clicks: number; leads: number; conversions: number; revenue: number };

const n = (v: unknown) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
const LEAD_TYPES = ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead", "onsite_web_lead"];
const PURCHASE_TYPES = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];
type Act = { action_type?: string; value?: string };
// Meta reports the same lead under several action types; take the largest instead of summing (avoids double counting).
const pick = (list: unknown, types: string[]) => Math.max(0, ...((list as Act[] | undefined) ?? []).filter((a) => types.includes(a.action_type ?? "")).map((a) => n(a.value)));

export function mapMetaRow(r: Record<string, unknown>): AdRow {
  return { date: String(r.date_start), campaignId: String(r.campaign_id), campaignName: String(r.campaign_name ?? r.campaign_id), adsetId: String(r.adset_id),
    adsetName: String(r.adset_name ?? r.adset_id), adId: String(r.ad_id), adName: String(r.ad_name ?? r.ad_id), spend: n(r.spend), impressions: Math.round(n(r.impressions)),
    clicks: Math.round(n(r.clicks)), leads: Math.round(pick(r.actions, LEAD_TYPES)), conversions: pick(r.actions, [...LEAD_TYPES, ...PURCHASE_TYPES]), revenue: pick(r.action_values, PURCHASE_TYPES) };
}

type G = { campaign?: { id?: string; name?: string }; adGroup?: { id?: string; name?: string }; adGroupAd?: { ad?: { id?: string; name?: string } };
  segments?: { date?: string }; metrics?: { costMicros?: string; impressions?: string; clicks?: string; conversions?: number; conversionsValue?: number } };
export function mapGoogleRow(raw: Record<string, unknown>): AdRow {
  const r = raw as G;
  const conv = n(r.metrics?.conversions);
  return { date: String(r.segments?.date), campaignId: String(r.campaign?.id), campaignName: r.campaign?.name ?? String(r.campaign?.id),
    adsetId: String(r.adGroup?.id), adsetName: r.adGroup?.name ?? String(r.adGroup?.id), adId: String(r.adGroupAd?.ad?.id), adName: r.adGroupAd?.ad?.name || `Ad ${r.adGroupAd?.ad?.id}`,
    spend: Math.round(n(r.metrics?.costMicros) / 1e4) / 100, impressions: Math.round(n(r.metrics?.impressions)), clicks: Math.round(n(r.metrics?.clicks)),
    leads: Math.round(conv), conversions: conv, revenue: n(r.metrics?.conversionsValue) };
}

/** Aggregates ad rows to campaign / ad-set / ad levels per day. */
export function rollup(rows: AdRow[]) {
  const levels = { campaigns: new Map<string, Agg>(), adsets: new Map<string, Agg>(), ads: new Map<string, Agg>() };
  const add = (m: Map<string, Agg>, id: string, parent: string | null, name: string, r: AdRow) => {
    const k = `${id}|${r.date}`;
    const a = m.get(k) ?? { externalId: id, parentExternalId: parent, campaignExternalId: r.campaignId, name, date: r.date, spend: 0, impressions: 0, clicks: 0, leads: 0, conversions: 0, revenue: 0 };
    a.spend = Math.round((a.spend + r.spend) * 100) / 100; a.impressions += r.impressions; a.clicks += r.clicks; a.leads += r.leads; a.conversions += r.conversions; a.revenue += r.revenue;
    m.set(k, a);
  };
  for (const r of rows) {
    add(levels.campaigns, r.campaignId, null, r.campaignName, r);
    add(levels.adsets, r.adsetId, r.campaignId, r.adsetName, r);
    add(levels.ads, r.adId, r.adsetId, r.adName, r);
  }
  return { campaigns: [...levels.campaigns.values()], adsets: [...levels.adsets.values()], ads: [...levels.ads.values()] };
}
