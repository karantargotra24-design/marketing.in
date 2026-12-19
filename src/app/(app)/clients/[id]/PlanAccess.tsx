import { asSystem } from "@/db/sql";
import { loadAccess, usage } from "@/services/entitlements";
import { LIMITS, LIMIT_KEYS, MODULES, MODULE_KEYS, resolveAccess, type Access, type ModuleKey } from "@/lib/entitlements";
import { formatDate, formatDateTime, formatINR } from "@/lib/format";
import { Badge, Card, CardHeader, Notice } from "@/ui/kit";
import { ConfirmSubmit } from "@/ui/forms";
import { AssignPlanForm, OverrideForm } from "../../billing/PlanForms";
import { cancelSubscriptionAction, setClientAccessAction } from "../../billing/planActions";

export const STATE_LABEL: Record<Access["state"], { label: string; tone: "good" | "info" | "warn" | "bad" | "neutral" }> = {
  active: { label: "Active", tone: "good" }, trial: { label: "Trial", tone: "info" }, grace: { label: "Grace period", tone: "warn" },
  expired: { label: "Expired", tone: "bad" }, no_plan: { label: "No subscription", tone: "bad" }, suspended: { label: "Suspended", tone: "bad" }, unmanaged: { label: "No plan", tone: "neutral" },
};

/** Client → "Plan & access": the Super Admin decides exactly what this client gets. Other staff see it read-only. */
export async function PlanAccess({ clientId, isOwner }: { clientId: string; isOwner: boolean }) {
  const d = await asSystem(async (tx) => {
    const access = await loadAccess(tx, clientId);
    const [c] = await tx<{ access_status: string; name: string }[]>`select access_status, name from agency.clients where id = ${clientId}`;
    const subs = await tx<{ id: string; plan: string; status: string; source: string; current_end: Date | null; cancel_at_period_end: boolean; created_at: Date; short_url: string | null }[]>`
      select s.id, p.name as plan, s.status, s.source, s.current_end, s.cancel_at_period_end, s.created_at, s.short_url
        from agency.client_subscriptions s join agency.billing_plans p on p.id = s.plan_id where s.client_id = ${clientId} order by s.created_at desc limit 20`;
    const plans = await tx<{ id: string; name: string; trial_days: number; amount_paise: number; period: string }[]>`
      select p.id, p.name, p.trial_days, p.amount_paise, p.period from agency.billing_plans p join agency.clients c on c.agency_id = p.agency_id where c.id = ${clientId} and p.active order by p.amount_paise, p.name`;
    const [o] = await tx<{ features: Record<string, unknown>; limits: Record<string, unknown>; expires_at: Date | null; note: string | null; updated_at: Date }[]>`
      select features, limits, expires_at, note, updated_at from agency.client_entitlements where client_id = ${clientId}`;
    // What the plan alone gives (override removed) – shown next to each override choice.
    const planOnly = access ? await loadPlanOnly(tx, clientId) : null;
    return { access, c, subs, plans, o, planOnly, used: await usage(tx, clientId) };
  });
  if (!d.access || !d.c) return null;
  const a = d.access, st = STATE_LABEL[a.state];
  const live = (s: { status: string }) => ["active", "authenticated", "trialing", "pending", "created"].includes(s.status);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="flex flex-col gap-4 lg:col-span-2">
        <Card>
          <CardHeader title="Current access" description="What this client can use right now. Enforced on the server for every page and action."
            actions={<Badge tone={st.tone}>{st.label}</Badge>} />
          <div className="px-5 py-4">
            <p className="text-[13px]"><span className="font-medium">{a.planName ?? "No plan"}</span> · <span className="text-muted">{a.reason}</span></p>
            <div className="mt-3 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">{MODULE_KEYS.map((k) => (
              <div key={k} className="flex items-center justify-between gap-2 border-b border-line py-1.5"><span>{MODULES[k].label}</span>
                <Badge tone={a.features[k] ? "good" : "neutral"}>{a.features[k] ? "On" : "Off"}</Badge></div>))}</div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{LIMIT_KEYS.map((k) => {
              const max = a.limits[k], used = d.used[k], over = max !== null && used >= max;
              return <div key={k} className="rounded-lg border border-line px-3 py-2"><div className="text-[11.5px] text-muted">{LIMITS[k].label}</div>
                <div className={`num text-[15px] font-semibold ${over ? "text-bad" : ""}`}>{used}<span className="text-[12px] font-normal text-muted"> / {max ?? "∞"}</span></div></div>;
            })}</div>
          </div>
        </Card>

        {isOwner && (
          <Card><CardHeader title="Override (Super Admin)" description={d.o ? `Active override${d.o.expires_at ? ` until ${formatDate(d.o.expires_at)}` : ""} · last changed ${formatDateTime(d.o.updated_at)}` : "Give or remove individual modules and limits for this client only. Audited."} />
            <div className="px-5 py-4"><OverrideForm clientId={clientId} planFeatures={d.planOnly!.features} planLimits={d.planOnly!.limits}
              current={d.o ? { features: d.o.features, limits: d.o.limits, expires_on: d.o.expires_at ? new Date(d.o.expires_at).toISOString().slice(0, 10) : "", note: d.o.note ?? "" } : null} /></div></Card>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {isOwner && (
          <Card><CardHeader title="Assign a plan" description="Trial or manual activation. For recurring card/UPI payments use Billing → New subscription (Razorpay)." />
            <div className="px-5 py-4"><AssignPlanForm clientId={clientId} plans={d.plans.map((p) => ({ id: p.id, name: p.name, trial_days: p.trial_days, price: p.amount_paise ? `${formatINR(p.amount_paise / 100)}/${p.period === "yearly" ? "yr" : p.period === "quarterly" ? "qtr" : "mo"}` : "Free" }))} /></div></Card>
        )}
        <Card><CardHeader title="Subscription history" />
          <ul className="divide-y divide-line text-[13px]">{d.subs.length === 0 && <li className="px-5 py-4 text-muted">No subscriptions yet.</li>}
            {d.subs.map((s) => (
              <li key={s.id} className="px-5 py-2.5">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{s.plan}</span><Badge tone={s.status === "active" || s.status === "authenticated" ? "good" : s.status === "trialing" ? "info" : s.status === "cancelled" || s.status === "expired" ? "neutral" : "warn"}>{s.status}</Badge></div>
                <p className="text-[12px] text-muted">{s.source === "manual" ? "Assigned manually" : "Razorpay"} · {formatDate(s.created_at)}{s.current_end ? ` → ${formatDate(s.current_end)}` : ""}{s.cancel_at_period_end ? " · cancels at period end" : ""}</p>
                {isOwner && live(s) && !s.cancel_at_period_end && (
                  <form action={cancelSubscriptionAction} className="mt-1.5"><input type="hidden" name="id" value={s.id} />
                    <ConfirmSubmit variant="secondary" message={s.source === "razorpay" ? "Cancel at the end of the current billing cycle? The client keeps access until then." : "Cancel this plan? Paid periods keep access until their end date; a trial ends now."}>Cancel</ConfirmSubmit></form>)}
              </li>))}</ul></Card>
        <Card><CardHeader title="Account status" />
          <div className="px-5 py-4 text-[13px]">
            {d.c.access_status === "suspended"
              ? <Notice tone="bad">Suspended: the portal and all paid features are paused. Data is kept.</Notice>
              : <p className="text-muted">Active. Suspending pauses the portal and every paid feature immediately, without deleting data.</p>}
            {isOwner && (
              <form action={setClientAccessAction} className="mt-3"><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="status" value={d.c.access_status === "suspended" ? "active" : "suspended"} />
                <ConfirmSubmit variant={d.c.access_status === "suspended" ? "secondary" : "danger"} message={d.c.access_status === "suspended" ? `Reactivate ${d.c.name}?` : `Suspend ${d.c.name}? Their portal and paid features stop immediately; no data is deleted.`}>
                  {d.c.access_status === "suspended" ? "Reactivate client" : "Suspend client"}</ConfirmSubmit></form>)}
          </div></Card>
      </div>
    </div>
  );
}

/** The same resolution without the override (so the override form can show "Plan gives"). */
async function loadPlanOnly(tx: Parameters<typeof loadAccess>[0], clientId: string): Promise<{ features: Record<ModuleKey, boolean>; limits: Access["limits"] }> {
  const [c] = await tx<{ access_status: string; portal_requires_subscription: boolean }[]>`select access_status, portal_requires_subscription from agency.clients where id = ${clientId}`;
  const subs = await tx<{ id: string; plan_id: string; status: string; source: "razorpay" | "manual"; current_end: Date | null; cancel_at_period_end: boolean; created_at: Date }[]>`
    select id, plan_id, status, source, current_end, cancel_at_period_end, created_at from agency.client_subscriptions where client_id = ${clientId}`;
  const plans = subs.length ? await tx<{ id: string; name: string; tier: string; features: Record<string, unknown>; limits: Record<string, unknown>; grace_days: number; expired_policy: "read_only" | "locked"; amount_paise: number; period: string }[]>`
    select id, name, tier, features, limits, grace_days, expired_policy, amount_paise, period from agency.billing_plans where id in ${tx(subs.map((s) => s.plan_id))}` : [];
  const r = resolveAccess({ client: { ...c, access_status: "active" }, subs, plans: new Map(plans.map((p) => [p.id, p])), subPlanId: (s) => (s as unknown as { plan_id: string }).plan_id, override: null });
  return { features: r.features, limits: r.limits };
}
