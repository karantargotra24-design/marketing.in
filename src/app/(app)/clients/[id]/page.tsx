import Link from "next/link";
import { notFound } from "next/navigation";
import { asSystem, asUser } from "@/db/sql";
import { getClient, listLeads, listStages } from "@/db/crm";
import { overview } from "@/db/dashboard";
import { requireStaff } from "@/services/auth";
import { PIPELINES } from "@/services/pipelines";
import { readServerEnv } from "@/lib/env";
import { formatINR, formatINRCompact, relativeTime } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader, ScoreBadge, SOURCE_LABELS, StageBadge, Stat, Tabs } from "@/ui/kit";
import { BarList, Funnel, TrendChart } from "@/ui/charts";
import { ConfirmSubmit, CopyButton } from "@/ui/forms";
import { AdAccountsForm, ClientEditForm, ClientLoginModal, CustomFieldForm } from "../ClientForms";
import { formatDateTime } from "@/lib/format";
import { removeCustomFieldAction, rotateWebhookAction } from "../actions";
import { PlanAccess } from "./PlanAccess";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const u = await requireStaff();
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await asUser(u.userId, async (tx) => {
    const c = await getClient(tx, id);
    if (!c) return null;
    return { c, stages: await listStages(tx, id), o: await overview(tx, id), leads: await listLeads(tx, { clientId: id, limit: 8 }) };
  });
  if (!d) notFound();
  const { c, stages, o, leads } = d;
  const cpl = o.m.ad_leads ? o.m.spend / o.m.ad_leads : null;

  return (
    <>
      <PageHeader back={{ href: "/clients", label: "Clients" }} title={c.name}
        description={[c.industry, c.city, `${PIPELINES[c.pipeline_template]?.label} pipeline`].filter(Boolean).join(" · ")}
        actions={<><LinkButton href={`/leads?client=${c.id}&view=board`}>Pipeline board</LinkButton><LinkButton href={`/reports/${c.id}`}>Client report</LinkButton><LinkButton href={`/leads?client=${c.id}&new=1`} variant="primary">Add lead</LinkButton></>} />
      <Tabs active={tab} items={[{ key: "overview", label: "Overview", href: `/clients/${c.id}` }, { key: "access", label: "Plan & access", href: `/clients/${c.id}?tab=access` }, { key: "settings", label: "Settings & integrations", href: `/clients/${c.id}?tab=settings` }]} />

      {tab === "access" ? <PlanAccess clientId={c.id} isOwner={u.role === "owner"} /> : tab === "settings" ? <Settings clientId={c.id} c={c} stages={stages} isOwner={u.role === "owner" || u.role === "admin"} agencyId={u.agencyId} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="New leads (30d)" value={o.k.leads_now} sub={`${o.k.leads_prev} in previous 30 days`} />
            <Stat label="Open pipeline" value={formatINRCompact(o.k.pipeline_value)} sub={`${o.k.open_leads} open · ${o.k.hot} hot`} />
            <Stat label="Converted (30d)" value={o.k.won_now} sub={`${o.k.overdue_followups} follow-ups overdue`} />
            <Stat label="Ad spend (30d)" value={formatINRCompact(o.m.spend)} sub={cpl ? `CPL ${formatINR(cpl)}` : "No campaign data"} />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2"><CardHeader title="Leads per day" /><div className="px-3 pb-3 pt-4"><TrendChart points={o.leadsDaily} label="Leads per day" /></div></Card>
            <Card><CardHeader title="Pipeline" /><div className="px-5 py-4"><Funnel stages={o.funnel} /></div></Card>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card><CardHeader title="Sources (30d)" /><div className="px-5 py-4"><BarList items={o.bySource.map((s) => ({ label: SOURCE_LABELS[s.source] ?? s.source, value: s.n }))} /></div></Card>
            <Card className="overflow-hidden lg:col-span-2">
              <CardHeader title="Latest leads" actions={<LinkButton href={`/leads?client=${c.id}`} size="sm">All leads</LinkButton>} />
              {leads.length === 0 ? <EmptyState title="No leads yet" description="Add one manually, import a CSV, or connect the webhook in Settings." /> : (
                <table className="tbl"><tbody>{leads.map((l) => (
                  <tr key={l.id}><td><Link href={`/leads/${l.id}`} className="font-medium hover:underline">{l.name}</Link><div className="text-[12px] text-muted">{l.interest ?? SOURCE_LABELS[l.source]}</div></td>
                    <td><StageBadge label={l.stage_label} kind={l.stage_kind} /></td><td><ScoreBadge score={l.score} /></td><td className="text-right text-[12px] text-muted">{relativeTime(l.created_at)}</td></tr>))}
                </tbody></table>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}

async function Settings({ clientId, c, stages, isOwner, agencyId }: { clientId: string; c: Awaited<ReturnType<typeof getClient>> & object; stages: { id: string; label: string; kind: string; key: string }[]; isOwner: boolean; agencyId: string }) {
  const env = readServerEnv();
  const appUrl = env.ok ? env.env.appUrl : "";
  const extra = await asSystem(async (tx) => {
    const [t] = await tx<{ lead_webhook_token: string }[]>`select lead_webhook_token from agency.clients where id = ${clientId} and agency_id = ${agencyId}`;
    const logins = await tx<{ id: string; full_name: string; email: string | null; active: boolean; client_role: string }[]>`
      select p.id, p.full_name, p.email, p.active, cu.client_role from agency.client_users cu join agency.profiles p on p.id = cu.user_id where cu.client_id = ${clientId} and cu.agency_id = ${agencyId}`;
    const [ads] = await tx<{ meta_ad_account_id: string | null; google_ads_customer_id: string | null; meta_page_id: string | null; ga4_property_id: string | null; portal_requires_subscription: boolean }[]>`
      select meta_ad_account_id, google_ads_customer_id, meta_page_id, ga4_property_id, portal_requires_subscription from agency.clients where id = ${clientId} and agency_id = ${agencyId}`;
    const syncs = await tx<{ provider: string; status: string; rows: number; error: string | null; started_at: Date }[]>`
      select provider, status, rows, error, started_at from agency.sync_runs where client_id = ${clientId} order by started_at desc limit 5`;
    return { token: t?.lead_webhook_token, logins, ads, syncs };
  });
  const url = `${appUrl}/api/webhooks/leads/${extra.token}`;
  const sample = `curl -X POST ${url} \\\n  -H "content-type: application/json" \\\n  -d '{"name":"Rahul Sharma","phone":"9876543210","source":"website","interest":"Creta SX","city":"Jammu"}'`;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="flex flex-col gap-4 lg:col-span-2">
        <Card><CardHeader title="Business details" /><div className="p-5"><ClientEditForm c={c} /></div></Card>
        <Card>
          <CardHeader title="Custom lead fields" description="Extra fields shown on every lead of this client (e.g. car model, trade-in, site visit date)." />
          <div className="p-5">
            {c.custom_fields.length > 0 && (
              <ul className="mb-4 flex flex-wrap gap-2">{c.custom_fields.map((f) => (
                <li key={f.key} className="flex items-center gap-1.5 rounded-lg border border-line py-1 pl-2.5 pr-1 text-[13px]">
                  {f.label}<span className="text-faint">· {f.type}</span>
                  <form action={removeCustomFieldAction}><input type="hidden" name="id" value={clientId} /><input type="hidden" name="key" value={f.key} /><button aria-label={`Remove ${f.label}`} className="rounded px-1.5 text-muted hover:bg-surface-2 hover:text-bad">×</button></form>
                </li>))}</ul>
            )}
            <CustomFieldForm clientId={clientId} />
          </div>
        </Card>
      </div>
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader title="Lead webhook" description="POST JSON leads here from website forms, Zapier, Make or landing pages." />
          <div className="flex flex-col gap-3 p-5 text-[13px]">
            <code className="break-all rounded-lg bg-surface-2 p-2.5 text-[12px]">{url}</code>
            <div className="flex gap-2"><CopyButton value={url} label="Copy URL" /><CopyButton value={sample} label="Copy curl example" />
              {isOwner && <form action={rotateWebhookAction}><input type="hidden" name="id" value={clientId} /><ConfirmSubmit variant="ghost" message="Rotate the token? The old URL stops working immediately.">Rotate</ConfirmSubmit></form>}
            </div>
            <p className="text-muted">Fields: name (required), phone, email, city, source, interest, budget, plus any custom field key. Limited to 60 requests/min.</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Ad accounts & sync" description="Live Meta / Google Ads data. CSV import still works as a fallback." />
          <div className="p-5"><AdAccountsForm c={{ id: clientId, ...extra.ads }} /></div>
          {extra.syncs.length > 0 && <ul className="divide-y divide-line border-t border-line text-[12.5px]">{extra.syncs.map((r, i) => (
            <li key={i} className="px-5 py-2"><Badge tone={r.status === "success" ? "good" : r.status === "failed" ? "bad" : "warn"}>{r.provider} · {r.status}</Badge> <span className="text-muted">{formatDateTime(r.started_at)}{r.rows ? ` · ${r.rows} rows` : ""}</span>{r.error && <p className="mt-0.5 text-faint">{r.error}</p>}</li>))}</ul>}
        </Card>
        <Card>
          <CardHeader title="Pipeline stages" />
          <ol className="flex flex-col gap-1.5 p-5 text-[13px]">{stages.map((s, i) => <li key={s.id} className="flex items-center justify-between"><span><span className="num mr-2 text-faint">{i + 1}</span>{s.label}</span><Badge tone={s.kind === "won" ? "good" : s.kind === "lost" ? "neutral" : "info"}>{s.key}</Badge></li>)}</ol>
        </Card>
        <Card>
          <CardHeader title="Client portal logins" actions={isOwner ? <ClientLoginModal clientId={clientId} /> : undefined} />
          <ul className="divide-y divide-line text-[13px]">
            {extra.logins.length === 0 && <li className="px-5 py-4 text-muted">No client logins. {isOwner ? "Add one to share live KPIs and content approvals." : "Only an Agency Admin can add them."}</li>}
            {extra.logins.map((l) => <li key={l.id} className="flex items-center justify-between px-5 py-2.5"><span>{l.full_name}<span className="block text-[12px] text-muted">{l.email}</span></span><span className="flex items-center gap-2"><Badge tone="neutral">{l.client_role === "member" ? "Client Team Member" : "Client Admin"}</Badge><Badge tone={l.active ? "good" : "neutral"}>{l.active ? "active" : "disabled"}</Badge></span></li>)}
          </ul>
        </Card>
      </div>
    </div>
  );
}
