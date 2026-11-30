import { asUser } from "@/db/sql";
import { listClients } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { razorpayConfigured, razorpayMode } from "@/services/billing";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, Notice, PageHeader } from "@/ui/kit";
import { InvoiceModal, PlanModal, SubscriptionModal } from "./BillingForms";
import { markInvoiceAction } from "./actions";

export const metadata = { title: "Billing" };
const tone = (s: string) => (["paid", "active", "authenticated"].includes(s) ? "good" : ["halted", "failed", "cancelled", "expired"].includes(s) ? "bad" : s === "draft" || s === "created" ? "neutral" : "info") as "good" | "bad" | "neutral" | "info";

export default async function BillingPage() {
  const u = await requireStaff();
  const owner = u.role === "owner";
  const d = await asUser(u.userId, async (tx) => ({
    clients: await listClients(tx),
    plans: await tx<{ id: string; name: string; amount_paise: number; period: string; razorpay_plan_id: string | null }[]>`select id, name, amount_paise, period, razorpay_plan_id from agency.billing_plans where active order by created_at`,
    subs: await tx<{ id: string; client: string; plan: string; status: string; short_url: string | null; current_end: Date | null }[]>`
      select s.id, c.name as client, p.name as plan, s.status, s.short_url, s.current_end from agency.client_subscriptions s join agency.clients c on c.id = s.client_id join agency.billing_plans p on p.id = s.plan_id order by s.created_at desc`,
    invoices: await tx<{ id: string; client: string; description: string; amount_paise: number; status: string; short_url: string | null; due_date: Date | null; paid_at: Date | null; razorpay_payment_link_id: string | null }[]>`
      select i.id, c.name as client, i.description, i.amount_paise, i.status, i.short_url, i.due_date, i.paid_at, i.razorpay_payment_link_id from agency.invoices i join agency.clients c on c.id = i.client_id order by i.created_at desc limit 100`,
    events: owner ? await tx<{ id: string; event: string; result: string | null; created_at: Date }[]>`select id, event, result, created_at from agency.billing_events order by created_at desc limit 20` : [],
  }));
  const connected = razorpayConfigured();
  const clientOpts = d.clients.map((c) => ({ id: c.id, name: c.name }));
  const outstanding = d.invoices.filter((i) => i.status === "issued" || i.status === "draft").reduce((s, i) => s + i.amount_paise, 0) / 100;
  return (
    <>
      <PageHeader title="Billing" description="Retainer subscriptions and one-time invoices for clients, collected through Razorpay (UPI, cards, netbanking)."
        actions={<>{owner && <PlanModal />}{d.plans.length > 0 && clientOpts.length > 0 && <SubscriptionModal clients={clientOpts} plans={d.plans.map((p) => ({ id: p.id, name: p.name }))} />}{clientOpts.length > 0 && <InvoiceModal clients={clientOpts} />}</>} />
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
          <Card><CardHeader title="Plans" />
            <ul className="divide-y divide-line text-[13px]">{d.plans.length === 0 && <li className="px-5 py-4 text-muted">{owner ? "Create a retainer plan." : "The owner creates plans."}</li>}
              {d.plans.map((p) => <li key={p.id} className="flex items-center justify-between px-5 py-2.5"><span>{p.name}<span className="block text-[12px] text-muted">{formatINR(p.amount_paise / 100)} / {p.period}</span></span><Badge tone={p.razorpay_plan_id ? "good" : "neutral"}>{p.razorpay_plan_id ? "in Razorpay" : "local only"}</Badge></li>)}</ul></Card>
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
