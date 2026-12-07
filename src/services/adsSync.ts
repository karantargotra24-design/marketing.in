import "server-only";
import { DISABLED_DETAIL, isProviderDisabled } from "@/integrations/state";
import { asSystem, type Tx } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import { hasEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { GRAPH_BASE } from "./messaging";
import { mapGoogleRow, mapMetaRow, rollup, type AdRow } from "./adsMapping";

export const metaAdsConfigured = () => hasEnv("META_ACCESS_TOKEN");
export const googleAdsConfigured = () => hasEnv("GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN");
const day = (d: Date) => d.toISOString().slice(0, 10);

async function fetchMeta(accountId: string, since: string, until: string): Promise<AdRow[]> {
  const fields = "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,actions,action_values";
  let url: string | null = `${GRAPH_BASE()}/${accountId}/insights?level=ad&time_increment=1&limit=500&fields=${fields}&time_range=${encodeURIComponent(JSON.stringify({ since, until }))}`;
  const rows: AdRow[] = [];
  for (let page = 0; url && page < 50; page++) {
    const res: Response = await fetch(url, { headers: { authorization: `Bearer ${process.env.META_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(30000) });
    const json = (await res.json().catch(() => ({}))) as { data?: Record<string, unknown>[]; paging?: { next?: string }; error?: { message?: string; code?: number } };
    if (!res.ok) throw new Error(`Meta API ${res.status}${json.error?.code ? ` (code ${json.error.code})` : ""}: ${json.error?.message ?? "error"}`);
    for (const r of json.data ?? []) rows.push(mapMetaRow(r));
    url = json.paging?.next ?? null;
  }
  return rows;
}

async function googleAccessToken(): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: process.env.GOOGLE_ADS_CLIENT_ID!, client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET!, refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN! }) });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(`Google OAuth ${res.status}: ${json.error_description ?? "token refresh failed"}`);
  return json.access_token;
}

async function fetchGoogle(customerId: string, since: string, until: string): Promise<AdRow[]> {
  const v = process.env.GOOGLE_ADS_API_VERSION || "v26";
  const query = `SELECT campaign.id, campaign.name, ad_group.id, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.name, segments.date,
    metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value
    FROM ad_group_ad WHERE segments.date BETWEEN '${since}' AND '${until}'`;
  const headers: Record<string, string> = { authorization: `Bearer ${await googleAccessToken()}`, "developer-token": process.env.GOOGLE_ADS_DEVELOPER_TOKEN!, "content-type": "application/json" };
  if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) headers["login-customer-id"] = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(/\D/g, "");
  const res = await fetch(`https://googleads.googleapis.com/${v}/customers/${customerId}/googleAds:searchStream`, { method: "POST", headers, body: JSON.stringify({ query }), signal: AbortSignal.timeout(60000) });
  const json = (await res.json().catch(() => null)) as { results?: Record<string, unknown>[] }[] | { error?: { message?: string } } | null;
  if (!res.ok || !Array.isArray(json)) throw new Error(`Google Ads API ${res.status}: ${(json as { error?: { message?: string } })?.error?.message ?? "error"}`);
  return json.flatMap((batch) => (batch.results ?? []).map(mapGoogleRow));
}

async function persist(tx: Tx, agencyId: string, clientId: string, platform: "meta" | "google", rows: AdRow[]) {
  const { campaigns, adsets, ads } = rollup(rows);
  const campaignIds = new Map<string, string>();
  for (const c of campaigns) {
    if (!campaignIds.has(c.externalId)) {
      // Match by external id, then adopt a CSV-imported campaign with the same name, else create.
      let [r] = await tx<{ id: string }[]>`select id from agency.campaigns where client_id = ${clientId} and platform = ${platform} and external_id = ${c.externalId}`;
      if (!r) [r] = await tx<{ id: string }[]>`update agency.campaigns set external_id = ${c.externalId}, last_synced_at = now()
        where client_id = ${clientId} and platform = ${platform} and name = ${c.name.slice(0, 200)} and external_id is null returning id`;
      if (!r) [r] = await tx<{ id: string }[]>`insert into agency.campaigns (agency_id, client_id, platform, name, external_id, status, last_synced_at)
        values (${agencyId}, ${clientId}, ${platform}, ${c.name.slice(0, 200)}, ${c.externalId}, 'active', now())
        on conflict (client_id, platform, name) do update set external_id = excluded.external_id, last_synced_at = now() returning id`;
      else await tx`update agency.campaigns set last_synced_at = now(), name = ${c.name.slice(0, 200)} where id = ${r.id}`;
      campaignIds.set(c.externalId, r.id);
    }
    const cid = campaignIds.get(c.externalId)!;
    await tx`insert into agency.campaign_metrics (agency_id, client_id, campaign_id, date, spend, impressions, clicks, leads, conversions, revenue)
      values (${agencyId}, ${clientId}, ${cid}, ${c.date}, ${c.spend}, ${c.impressions}, ${c.clicks}, ${c.leads}, ${Math.round(c.conversions)}, ${c.revenue})
      on conflict (campaign_id, date) do update set spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks, leads = excluded.leads, conversions = excluded.conversions, revenue = excluded.revenue`;
  }
  for (const [level, list] of [["campaign", campaigns], ["adset", adsets], ["ad", ads]] as const) {
    for (const r of list) {
      await tx`insert into agency.ad_insights (agency_id, client_id, campaign_id, platform, level, external_id, parent_external_id, name, date, spend, impressions, clicks, leads, conversions, revenue)
        values (${agencyId}, ${clientId}, ${campaignIds.get(r.campaignExternalId) ?? null}, ${platform}, ${level}, ${r.externalId}, ${r.parentExternalId}, ${r.name.slice(0, 300)}, ${r.date},
                ${r.spend}, ${r.impressions}, ${r.clicks}, ${r.leads}, ${r.conversions}, ${r.revenue})
        on conflict (client_id, platform, level, external_id, date) do update set name = excluded.name, spend = excluded.spend, impressions = excluded.impressions,
          clicks = excluded.clicks, leads = excluded.leads, conversions = excluded.conversions, revenue = excluded.revenue, campaign_id = excluded.campaign_id`;
    }
  }
  return campaigns.length + adsets.length + ads.length;
}

/** Syncs one client's ad accounts for the last `days` days. Each provider gets its own sync_runs row. */
export async function syncClientAds(clientId: string, days = 7): Promise<{ provider: string; status: string; rows: number; error?: string }[]> {
  const [c] = await asSystem((tx) => tx<{ agency_id: string; meta_ad_account_id: string | null; google_ads_customer_id: string | null }[]>`
    select agency_id, meta_ad_account_id, google_ads_customer_id from agency.clients where id = ${clientId}`);
  if (!c) throw new Error("Client not found");
  const planBlock = await asSystem((tx) => featureBlock(tx, clientId, "ads_sync"));
  if (planBlock) return [{ provider: "plan", status: "skipped", rows: 0, error: planBlock }];
  const until = new Date(), since = new Date(Date.now() - (days - 1) * 864e5);
  const results: { provider: string; status: string; rows: number; error?: string }[] = [];
  for (const provider of ["meta", "google"] as const) {
    const account = provider === "meta" ? c.meta_ad_account_id : c.google_ads_customer_id;
    if (!account) continue;
    const hasKeys = provider === "meta" ? metaAdsConfigured() : googleAdsConfigured();
    const off = hasKeys && (await isProviderDisabled(c.agency_id, provider === "meta" ? "meta_ads" : "google_ads"));
    const configured = hasKeys && !off;
    const reason = off ? DISABLED_DETAIL[provider === "meta" ? "meta_ads" : "google_ads"] : "API credentials not set";
    const [run] = await asSystem((tx) => tx<{ id: string }[]>`insert into agency.sync_runs (agency_id, client_id, provider, status) values (${c.agency_id}, ${clientId}, ${provider}, ${configured ? "running" : "skipped"}) returning id`);
    if (!configured) {
      await asSystem((tx) => tx`update agency.sync_runs set error = ${reason}, finished_at = now() where id = ${run.id}`);
      results.push({ provider, status: "skipped", rows: 0, error: reason }); continue;
    }
    try {
      const rows = provider === "meta" ? await fetchMeta(account, day(since), day(until)) : await fetchGoogle(account, day(since), day(until));
      const n = await asSystem((tx) => persist(tx, c.agency_id, clientId, provider, rows));
      await asSystem((tx) => tx`update agency.sync_runs set status = 'success', rows = ${n}, finished_at = now() where id = ${run.id}`);
      results.push({ provider, status: "success", rows: n });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await asSystem((tx) => tx`update agency.sync_runs set status = 'failed', error = ${msg.slice(0, 1000)}, finished_at = now() where id = ${run.id}`);
      await log.error(`ads.sync.${provider}`, e, { agencyId: c.agency_id, clientId });
      results.push({ provider, status: "failed", rows: 0, error: msg });
    }
  }
  return results;
}

/**
 * Scheduler: sync clients with a mapped ad account (last 3 days, for late attribution), stalest first.
 * Stops starting new clients once `deadline` (epoch ms) is near, so the request stays under the host's
 * 120 s limit (Hostinger); the remaining clients are picked up on the next run.
 */
export async function syncAllAds(deadline = Date.now() + 90_000) {
  const clients = await asSystem((tx) => tx<{ id: string }[]>`
    select c.id from agency.clients c
     where c.status = 'active' and (c.meta_ad_account_id is not null or c.google_ads_customer_id is not null)
     order by (select max(started_at) from agency.sync_runs r where r.client_id = c.id and r.status = 'success') asc nulls first`);
  let ok = 0, failed = 0, skipped = 0, deferred = 0;
  for (const c of clients) {
    if (Date.now() > deadline - 20_000) { deferred++; continue; }
    for (const r of await syncClientAds(c.id, 3)) r.status === "success" ? ok++ : r.status === "failed" ? failed++ : skipped++;
  }
  return { clients: clients.length, ok, failed, skipped, deferred };
}
