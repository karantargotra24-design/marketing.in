import { asUser } from "@/db/sql";
import { nowMs } from "@/lib/clock";
import { listClients } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { razorpayConfigured, razorpayMode } from "@/services/billing";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, Notice, PageHeader, Stat } from "@/ui/kit";
import { InvoiceModal, SubscriptionModal } from "./BillingForms";
import { PlanEditor, SyncPlansButton, type PlanFormData } from "./PlanForms";
import { archivePlanAction, createStarterPlansAction } from "./planActions";
import { asSystem } from "@/db/sql";
import { loadAccess } from "@/services/entitlements";
import { MODULE_KEYS, STARTER_PLANS, monthlyPaise, type Access } from "@/lib/entitlements";
import { STATE_LABEL } from "../clients/[id]/PlanAccess";
import Link from "next/link";
import { markInvoiceAction } from "./actions";

export const metadata = { title: "Billing" };
const tone = (s: string) => (["paid", "active", "authenticated"].includes(s) ? "good" : ["halted", "failed", "cancelled", "expired"].includes(s) ? "bad" : s === "draft" || s === "created" ? "neutral" : "info") as "good" | "bad" | "neutral" | "info";

export default async function BillingPage() {
  const u = await requireStaff();
  const owner = u.role === "owner";
  const d = await asUser(u.userId, async (tx) => ({
    clients: await listClients(tx),
    plans: await tx<(PlanFormData & { active: boolean })[]>`select id, name, tier, description, amount_paise, period, trial_days, grace_days, expired_policy, features, limits, razorpay_plan_id, active
      from agency.billing_plans order by active desc, amount_paise, created_at`,
    subs: await tx<{ id: string; client: string; plan: string; status: string; short_url: string | null; current_end: Date | null }[]>`
      select s.id, c.name as client, p.name as plan, s.status, s.short_url, s.current_end from agency.client_subscriptions s join agency.clients c on c.id = s.client_id join agency.billing_plans p on p.id = s.plan_id order by s.created_at desc`,
    invoices: await tx<{ id: string; client: string; description: string; amount_paise: number; status: string; short_url: string | null; due_date: Date | null; paid_at: Date | null; razorpay_payment_link_id: string | null }[]>`
      select i.id, c.name as client, i.description, i.amount_paise, i.status, i.short_url, i.due_date, i.paid_at, i.razorpay_payment_link_id from agency.invoices i join agency.clients c on c.id = i.client_id order by i.created_at desc limit 100`,
    events: owner ? await tx<{ id: string; event: string; result: string | null; created_at: Date }[]>`select id, event, result, created_at from agency.billing_events order by created_at desc limit 20` : [],
  }));
  // Subscription analytics: each client's live access, from the same resolver that enforces it.
  const rows = await asSystem(async (tx) => {
    const out: { id: string; name: string; a: Access; planId: string | null }[] = [];
    for (const c of d.clients) {
      const a = await loadAccess(tx, c.id);
      const [s] = await tx<{ plan_id: string }[]>`select plan_id from agency.client_subscriptions where client_id = ${c.id} and status in ('active','authenticated','trialing','pending','halted') order by created_at desc limit 1`;
      if (a) out.push({ id: c.id, name: c.name, a, planId: s?.plan_id ?? null });
    }
    return out;
  });
  const planById = new Map(d.plans.map((p) => [p.id, p]));
  const paying = rows.filter((r) => (r.a.state === "active" || r.a.state === "grace") && r.planId && (planById.get(r.planId)?.amount_paise ?? 0) > 0);
  const mrr = paying.reduce((s, r) => s + monthlyPaise(planById.get(r.planId!)!), 0) / 100;
  const count = (st: Access["state"]) => rows.filter((r) => r.a.state === st).length;
  const trialsEnding = rows.filter((r) => r.a.state === "trial" && r.a.until && +new Date(r.a.until) - nowMs() < 7 * 864e5).length;
  const activePlans = d.plans.filter((p) => p.active);
  const missingTiers = STARTER_PLANS.filter((t) => !activePlans.some((p) => p.tier === t.tier)).map((t) => t.name);
  const connected = razorpayConfigured();
  const paidPlans = activePlans.filter((p) => p.amount_paise >= 100);
  const unsynced = paidPlans.filter((p) => !p.razorpay_plan_id).length;
  const clientOpts = d.clients.map((c) => ({ id: c.id, name: c.name }));
  const outstanding = d.invoices.filter((i) => i.status === "issued" || i.status === "draft").reduce((s, i) => s + i.amount_paise, 0) / 100;
  return (
    <>
      <PageHeader title="Billing" description="Retainer subscriptions and one-time invoices for clients, collected through Razorpay (UPI, cards, netbanking)."
        actions={<>{owner && <PlanEditor />}{owner && activePlans.length > 0 && clientOpts.length > 0 && <SubscriptionModal clients={clientOpts} plans={activePlans.filter((p) => p.amount_paise > 0).map((p) => ({ id: p.id, name: p.name }))} />}{clientOpts.length > 0 && <InvoiceModal clients={clientOpts} />}</>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Monthly recurring revenue" value={formatINR(mrr)} sub={`${paying.length} paying client${paying.length === 1 ? "" : "s"} · ARR ${formatINR(mrr * 12)}`} />
        <Stat label="Active" value={count("active")} sub={`${count("unmanaged")} without a plan`} />
        <Stat label="On trial" value={count("trial")} sub={trialsEnding ? `${trialsEnding} ending within 7 days` : "None ending this week"} />
        <Stat label="Grace period" value={count("grace")} sub="Renewal overdue" />
        <Stat label="Expired / suspended" value={count("expired") + count("no_plan") + count("suspended")} sub="Data kept" />
      </div>
      <div className="mb-4">{connected
        ? <Notice tone={razorpayMode() === "live" ? "warn" : "info"}>Razorpay connected in <strong>{razorpayMode().toUpperCase()}</strong> mode. Payment status updates arrive by webhook at <code>/api/webhooks/razorpay</code>.</Notice>
        : <Notice tone="warn"><strong>Requires API credentials.</strong> Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET (use test keys first) and RAZORPAY_WEBHOOK_SECRET. Until then invoices are drafts you mark paid by hand and subscriptions are disabled.</Notice>}</div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title="Invoices" description={`Outstanding ${formatINR(outstanding)}`} />
          {d.invoices.length === 0 ? <EmptyState title="No invoices yet" /> : (
            <table className="tbl"><thead><tr><th>Client</th><th>Description</th><th className="text-right">Amount</th><th>Status</th><th>Due</th><th /></tr></thead>
              <tbody>{d.invoices.map((i) => (
                <tr key={i.id}><td className="font-medium">{i.client}</td><td className="max-w-[220px] truncate text-muted">{i.description}</td><td className="num text-right">{formatINR(i.amount_paise / 100)}</td>
                  <td><Badge tone={tone(i.status)}>{i.status}</Badge></td><td className="text-[12.5px] text-muted">{i.paid_at ? `paid ${formatDate(i.paid_at)}` : formatDate(i.due_date)}</td>
                  <td className="text-right">{i.short_url ? <a href={i.short_url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] underline">Pay link</a>
                    : i.status === "draft" && <form action={markInvoiceAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="status" value="paid" /><button className="text-[12.5px] underline">Mark paid</button></form>}</td></tr>))}</tbody></table>
          )}
        </Card>
        <div className="flex flex-col gap-4">
          <Card><CardHeader title="Plans" description="What each plan includes. Edits apply to subscribers immediately." />
            <ul className="divide-y divide-line text-[13px]">{d.plans.length === 0 && <li className="px-5 py-4 text-muted">{owner ? "No plans yet." : "The Super Admin creates plans."}</li>}
              {owner && missingTiers.length > 0 && <li className="px-5 py-3"><form action={createStarterPlansAction}><button className="rounded-lg border border-line px-3 py-1.5 text-[12.5px] hover:bg-surface-2">Add suggested plans ({missingTiers.join(", ")})</button></form>
                <p className="mt-1 text-[11.5px] text-muted">Suggested prices and contents; edit them freely afterwards.</p></li>}
              {owner && connected && paidPlans.length > 0 && <li className="px-5 py-3"><SyncPlansButton count={unsynced} mode={razorpayMode()} /></li>}
              {d.plans.map((p) => {
                const n = MODULE_KEYS.filter((k) => p.features[k] === true).length;
                const subs = rows.filter((r) => r.planId === p.id).length;
                return <li key={p.id} className={`px-5 py-2.5 ${p.active ? "" : "opacity-60"}`}>
                  <div className="flex items-center justify-between gap-2"><span className="font-medium">{p.name}</span>
                    <span className="flex items-center gap-1">{!p.active && <Badge>archived</Badge>}<Badge tone={p.razorpay_plan_id ? "good" : "neutral"}>{p.razorpay_plan_id ? "Razorpay" : p.amount_paise ? "local" : "free"}</Badge>{owner && <PlanEditor plan={p} />}</span></div>
                  <p className="text-[12px] text-muted">{p.amount_paise ? `${formatINR(p.amount_paise / 100)} / ${p.period === "yearly" ? "year" : p.period === "quarterly" ? "quarter" : "month"}` : "Free"}{p.trial_days ? ` · ${p.trial_days}-day trial` : ""} · {n} modules · {subs} client{subs === 1 ? "" : "s"}</p>
                  {owner && <form action={archivePlanAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={String(!p.active)} /><button className="text-[12px] text-muted underline">{p.active ? "Archive (existing clients keep it)" : "Restore"}</button></form>}
                </li>; })}</ul></Card>
          <Card><CardHeader title="Client access" description="Plan and status per client" />
            <ul className="divide-y divide-line text-[13px]">{rows.length === 0 && <li className="px-5 py-4 text-muted">No clients yet.</li>}
              {rows.map((r) => <li key={r.id} className="flex items-center justify-between gap-2 px-5 py-2"><Link href={`/clients/${r.id}?tab=access`} className="hover:underline">{r.name}<span className="block text-[12px] text-muted">{r.a.planName ?? "No plan"}{r.a.overrideActive ? " · override" : ""}</span></Link>
                <Badge tone={STATE_LABEL[r.a.state].tone}>{STATE_LABEL[r.a.state].label}</Badge></li>)}</ul></Card>
          <Card><CardHeader title="Subscriptions" />
            <ul className="divide-y divide-line text-[13px]">{d.subs.length === 0 && <li className="px-5 py-4 text-muted">None yet.</li>}
              {d.subs.map((s) => <li key={s.id} className="px-5 py-2.5"><div className="flex justify-between"><span className="font-medium">{s.client}</span><Badge tone={tone(s.status)}>{s.status}</Badge></div>
                <p className="text-[12px] text-muted">{s.plan}{s.current_end ? ` · renews ${formatDate(s.current_end)}` : ""}{s.short_url && <> · <a href={s.short_url} target="_blank" rel="noopener noreferrer" className="underline">auth link</a></>}</p></li>)}</ul></Card>
          {owner && <Card><CardHeader title="Webhook events" description="Idempotent, last 20" />
            <ul className="divide-y divide-line text-[12.5px]">{d.events.length === 0 && <li className="px-5 py-4 text-muted">No events received.</li>}
              {d.events.map((e) => <li key={e.id} className="px-5 py-2"><code>{e.event}</code> <span className="text-muted">· {e.result} · {formatDateTime(e.created_at)}</span></li>)}</ul></Card>}
        </div>
      </div>
    </>
  );
}
