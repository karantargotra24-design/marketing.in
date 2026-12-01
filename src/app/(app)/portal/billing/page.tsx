import { redirect } from "next/navigation";
import { asUser } from "@/db/sql";
import { isStaff, requireUser } from "@/services/auth";
import { formatDate, formatINR } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/ui/kit";
import { portalContext } from "@/services/entitlements";
import { MODULES, MODULE_KEYS, LIMITS, LIMIT_KEYS } from "@/lib/entitlements";
import { AccessBanner } from "@/ui/access";

export const metadata = { title: "Billing" };
export default async function PortalBilling() {
  const u = await requireUser();
  if (isStaff(u)) redirect("/billing");
  if (u.clientRole !== "admin") redirect("/portal"); // Client Team Members have no billing access (also enforced by RLS)
  const d = await asUser(u.userId, async (tx) => ({
    invoices: await tx<{ id: string; description: string; amount_paise: number; status: string; short_url: string | null; due_date: Date | null; paid_at: Date | null }[]>`
      select id, description, amount_paise, status, short_url, due_date, paid_at from agency.invoices where status <> 'draft' order by created_at desc limit 50`,
    subs: await tx<{ id: string; status: string; short_url: string | null; current_end: Date | null }[]>`select id, status, short_url, current_end from agency.client_subscriptions order by created_at desc`,
  }));
  const ctx = await portalContext(u);
  const a = ctx?.access;
  const included = a ? MODULE_KEYS.filter((k) => a.features[k]) : [];
  return (
    <>
      <PageHeader title="Billing" description="Your plan, subscription and invoices. Payments are processed securely by Razorpay." />
      {a && <AccessBanner access={a} />}
      {a && a.state !== "unmanaged" && (
        <Card className="mb-4"><CardHeader title={a.planName ? `Your plan: ${a.planName}` : "Your plan"} description={a.state === "suspended" ? "Account paused" : undefined} />
          <div className="grid gap-4 px-5 py-4 text-[13px] sm:grid-cols-2">
            <div><div className="mb-1.5 text-[12px] font-medium text-muted">Included</div>
              {included.length ? <ul className="space-y-1">{included.map((k) => <li key={k}>✓ {MODULES[k].label}</li>)}</ul> : <p className="text-muted">Nothing is active right now.</p>}</div>
            <div><div className="mb-1.5 text-[12px] font-medium text-muted">Limits</div>
              <ul className="space-y-1">{LIMIT_KEYS.map((k) => <li key={k}>{LIMITS[k].label}: <span className="num">{a.limits[k] ?? "Unlimited"}</span></li>)}</ul></div>
          </div></Card>
      )}
      <Card className="mb-4"><CardHeader title="Subscription" />
        <ul className="divide-y divide-line text-[13px]">{d.subs.length === 0 && <li className="px-5 py-4 text-muted">No subscription set up.</li>}
          {d.subs.map((s) => <li key={s.id} className="flex items-center justify-between px-5 py-3"><span><Badge tone={s.status === "active" ? "good" : "warn"}>{s.status}</Badge>{s.current_end && <span className="ml-2 text-muted">renews {formatDate(s.current_end)}</span>}</span>
            {s.short_url && s.status !== "active" && <a href={s.short_url} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-ink px-3 py-1.5 text-[12.5px] text-surface">Authorise payment</a>}</li>)}</ul></Card>
      <Card className="overflow-hidden"><CardHeader title="Invoices" />
        {d.invoices.length === 0 ? <EmptyState title="No invoices" /> : (
          <table className="tbl"><tbody>{d.invoices.map((i) => (
            <tr key={i.id}><td>{i.description}</td><td className="num text-right">{formatINR(i.amount_paise / 100)}</td><td><Badge tone={i.status === "paid" ? "good" : "info"}>{i.status}</Badge></td>
              <td className="text-[12.5px] text-muted">{i.paid_at ? `paid ${formatDate(i.paid_at)}` : i.due_date ? `due ${formatDate(i.due_date)}` : ""}</td>
              <td className="text-right">{i.status === "issued" && i.short_url && <a href={i.short_url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] underline">Pay now</a>}</td></tr>))}</tbody></table>
        )}</Card>
    </>
  );
}
