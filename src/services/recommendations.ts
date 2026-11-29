/**
 * Rule-based campaign recommendations (not AI). Each rule states the numbers it used,
 * so a person can check it before acting. Nothing is changed on the ad platform automatically.
 */
export type CampaignStats = {
  id: string; name: string; platform: string; status: string;
  spend: number; impressions: number; clicks: number; leads: number; conversions: number; revenue: number;
};
export type Recommendation = { campaignId: string; campaign: string; severity: "high" | "medium" | "low"; title: string; detail: string; action: string };

export function campaignKpis(c: Pick<CampaignStats, "spend" | "impressions" | "clicks" | "leads" | "revenue">) {
  return {
    ctr: c.impressions ? c.clicks / c.impressions : null,
    cpc: c.clicks ? c.spend / c.clicks : null,
    cpl: c.leads ? c.spend / c.leads : null,
    cpm: c.impressions ? (c.spend / c.impressions) * 1000 : null,
    roas: c.spend && c.revenue ? c.revenue / c.spend : null,
  };
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function recommend(campaigns: CampaignStats[]): Recommendation[] {
  const active = campaigns.filter((c) => c.status === "active" && c.spend > 0);
  const totLeads = active.reduce((s, c) => s + c.leads, 0);
  const totSpend = active.reduce((s, c) => s + c.spend, 0);
  const avgCpl = totLeads ? totSpend / totLeads : null;
  const out: Recommendation[] = [];

  for (const c of active) {
    const k = campaignKpis(c);
    if (c.leads === 0 && c.spend >= 2000)
      out.push({ campaignId: c.id, campaign: c.name, severity: "high", title: "Spending with no leads",
        detail: `${inr(c.spend)} spent and 0 leads in this period.`, action: "Check the form/landing page and tracking first, then pause or rebuild the ad set." });
    if (avgCpl && k.cpl && c.leads >= 3 && k.cpl > avgCpl * 1.5)
      out.push({ campaignId: c.id, campaign: c.name, severity: "medium", title: "Cost per lead well above average",
        detail: `CPL ${inr(k.cpl)} vs account average ${inr(avgCpl)} (${Math.round((k.cpl / avgCpl - 1) * 100)}% higher).`, action: "Shift 20–30% of budget to the best CPL campaign, or test new creatives/audience." });
    if (k.ctr != null && c.impressions >= 5000 && k.ctr < 0.008)
      out.push({ campaignId: c.id, campaign: c.name, severity: "medium", title: "Low click-through rate",
        detail: `CTR ${(k.ctr * 100).toFixed(2)}% on ${c.impressions.toLocaleString("en-IN")} impressions (below 0.8%).`, action: "Refresh the hook and first 3 seconds of creative; tighten targeting." });
    if (avgCpl && k.cpl && c.leads >= 5 && k.cpl < avgCpl * 0.7)
      out.push({ campaignId: c.id, campaign: c.name, severity: "low", title: "Strong performer — room to scale",
        detail: `CPL ${inr(k.cpl)} is ${Math.round((1 - k.cpl / avgCpl) * 100)}% below average with ${c.leads} leads.`, action: "Raise budget 15–20% every 3–4 days while CPL holds." });
    if (k.roas != null && k.roas < 1 && c.spend >= 5000)
      out.push({ campaignId: c.id, campaign: c.name, severity: "high", title: "Revenue below spend",
        detail: `ROAS ${k.roas.toFixed(2)}x on ${inr(c.spend)} spend.`, action: "Review offer and lead quality with the sales team before adding budget." });
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
