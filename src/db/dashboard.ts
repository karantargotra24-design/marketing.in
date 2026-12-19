import "server-only";
import type { Tx } from "./sql";
import { isoDay } from "@/lib/format";

/** Agency-wide (or one-client) KPIs. RLS decides which rows are visible. One statement (one network round trip:
 *  the database is far from the app servers); every part is the same query it was when they ran separately. */
export async function overview(tx: Tx, clientId: string | null, days = 30) {
  const cid = clientId, span = days + " days", span2 = days * 2 + " days";
  type K = { leads_now: number; leads_prev: number; won_now: number; open_leads: number; pipeline_value: number; hot: number; overdue_followups: number };
  type M = { spend: number; ad_leads: number; clicks: number; impressions: number; revenue: number; spend_prev: number };
  const [r] = await tx<{ k: K; m: M; daily: { d: string; n: number }[]; spend_daily: { d: string; v: number }[]; by_source: { source: string; n: number }[]; funnel: { label: string; kind: string; n: number }[] }[]>`
    with k as (
      select
        count(*) filter (where l.created_at > now() - ${span}::interval)::int as leads_now,
        count(*) filter (where l.created_at <= now() - ${span}::interval and l.created_at > now() - ${span2}::interval)::int as leads_prev,
        count(*) filter (where s.kind = 'won' and l.updated_at > now() - ${span}::interval)::int as won_now,
        count(*) filter (where s.kind = 'open')::int as open_leads,
        coalesce(sum(coalesce(l.value, l.budget)) filter (where s.kind = 'open'), 0)::float8 as pipeline_value,
        count(*) filter (where s.kind = 'open' and l.score >= 70)::int as hot,
        count(*) filter (where s.kind = 'open' and l.next_follow_up_at < now())::int as overdue_followups
      from agency.leads l left join agency.pipeline_stages s on s.id = l.stage_id
      where (${cid}::uuid is null or l.client_id = ${cid}::uuid)
    ), m as (
      select coalesce(sum(spend) filter (where date > current_date - ${days}::int), 0)::float8 as spend,
             coalesce(sum(leads) filter (where date > current_date - ${days}::int), 0)::int as ad_leads,
             coalesce(sum(clicks) filter (where date > current_date - ${days}::int), 0)::int as clicks,
             coalesce(sum(impressions) filter (where date > current_date - ${days}::int), 0)::int as impressions,
             coalesce(sum(revenue) filter (where date > current_date - ${days}::int), 0)::float8 as revenue,
             coalesce(sum(spend) filter (where date <= current_date - ${days}::int and date > current_date - ${days * 2}::int), 0)::float8 as spend_prev
        from agency.campaign_metrics where (${cid}::uuid is null or client_id = ${cid}::uuid)
    ), daily as (
      select to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as d, count(*)::int as n from agency.leads
       where created_at > now() - ${span}::interval and (${cid}::uuid is null or client_id = ${cid}::uuid) group by 1
    ), spend_daily as (
      select to_char(date, 'YYYY-MM-DD') as d, sum(spend)::float8 as v from agency.campaign_metrics
       where date > current_date - ${days}::int and (${cid}::uuid is null or client_id = ${cid}::uuid) group by 1
    ), by_source as (
      select source, count(*)::int as n from agency.leads where created_at > now() - ${span}::interval
         and (${cid}::uuid is null or client_id = ${cid}::uuid) group by source
    ), funnel as (
      select s.label, s.kind, count(l.id)::int as n, min(s.position) as pos from agency.pipeline_stages s
        left join agency.leads l on l.stage_id = s.id
       where (${cid}::uuid is null or s.client_id = ${cid}::uuid) group by s.label, s.kind
    )
    select (select row_to_json(k) from k) as k, (select row_to_json(m) from m) as m,
           coalesce((select json_agg(json_build_object('d', d, 'n', n)) from daily), '[]'::json) as daily,
           coalesce((select json_agg(json_build_object('d', d, 'v', v)) from spend_daily), '[]'::json) as spend_daily,
           coalesce((select json_agg(json_build_object('source', source, 'n', n) order by n desc) from by_source), '[]'::json) as by_source,
           coalesce((select json_agg(json_build_object('label', label, 'kind', kind, 'n', n) order by pos, label) from funnel), '[]'::json) as funnel`;
  const { k, m, daily, spend_daily: spendDaily, by_source: bySource, funnel } = r;

  const fill = (rows: { d: string; v: number }[]) => {
    const map = new Map(rows.map((r) => [r.d, r.v]));
    return Array.from({ length: days }, (_, i) => {
      const d = new Date(Date.now() - (days - 1 - i) * 864e5);
      const key = isoDay(d);
      return { label: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(d), value: map.get(key) ?? 0 };
    });
  };
  return {
    k, m,
    leadsDaily: fill(daily.map((r) => ({ d: r.d, v: r.n }))),
    spendDaily: fill(spendDaily),
    bySource, funnel: funnel.map((f) => ({ label: f.label, kind: f.kind, count: f.n })),
  };
}

export async function clientPerformance(tx: Tx, days = 30) {
  return tx<{ id: string; name: string; industry: string | null; status: string; leads: number; open: number; won: number; spend: number; ad_leads: number }[]>`
    select c.id, c.name, c.industry, c.status,
      (select count(*) from agency.leads l where l.client_id = c.id and l.created_at > now() - ${days + " days"}::interval)::int as leads,
      (select count(*) from agency.leads l join agency.pipeline_stages s on s.id = l.stage_id where l.client_id = c.id and s.kind = 'open')::int as open,
      (select count(*) from agency.leads l join agency.pipeline_stages s on s.id = l.stage_id where l.client_id = c.id and s.kind = 'won' and l.updated_at > now() - ${days + " days"}::interval)::int as won,
      (select coalesce(sum(spend),0) from agency.campaign_metrics m where m.client_id = c.id and m.date > current_date - ${days}::int) as spend,
      (select coalesce(sum(leads),0) from agency.campaign_metrics m where m.client_id = c.id and m.date > current_date - ${days}::int)::int as ad_leads
    from agency.clients c where c.status <> 'archived' order by leads desc, c.name limit 50`;
}

export async function recentActivity(tx: Tx, limit = 12) {
  return tx<{ id: string; type: string; body: string; created_at: Date; lead_id: string; lead_name: string; client_name: string; actor: string | null; actor_type: string }[]>`
    select a.id, a.type, a.body, a.created_at, a.lead_id, l.name as lead_name, c.name as client_name, p.full_name as actor, a.actor_type
      from agency.activities a join agency.leads l on l.id = a.lead_id join agency.clients c on c.id = a.client_id
      left join agency.profiles p on p.id = a.actor_user_id order by a.created_at desc limit ${limit}`;
}

/** Automation, AI and task health for the dashboard, in one statement without parameters (one round trip). */
export async function opsHealth(tx: Tx) {
  const [r] = await tx<{ runs: number; failed: number; active: number; msgs: number; tokens: number; open: number; overdue: number }[]>`
    select (select count(*) from agency.automation_runs where created_at > now() - interval '7 days' and status <> 'skipped')::int as runs,
           (select count(*) from agency.automation_runs where created_at > now() - interval '7 days' and status in ('failed','partial'))::int as failed,
           (select count(*) from agency.automations where enabled)::int as active,
           ai.msgs, ai.tokens, t.open, t.overdue
      from (select count(*)::int as msgs, coalesce(sum(coalesce(tokens_in,0) + coalesce(tokens_out,0)),0)::int as tokens
              from agency.ai_messages where role = 'assistant' and created_at > now() - interval '7 days') ai,
           (select count(*) filter (where status = 'open')::int as open, count(*) filter (where status = 'open' and due_at < now())::int as overdue from agency.tasks) t`;
  return { automations: { runs: r.runs, failed: r.failed, active: r.active }, ai: { msgs: r.msgs, tokens: r.tokens }, tasks: { open: r.open, overdue: r.overdue } };
}
