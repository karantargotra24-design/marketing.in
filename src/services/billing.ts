import "server-only";
import { asSystem } from "@/db/sql";
import { hasEnv } from "@/lib/env";
import { log } from "@/lib/log";

/** Razorpay (REST v1). Use TEST mode keys until verified end to end; the key id prefix shows the mode. */
export const razorpayConfigured = () => hasEnv("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET");
export const razorpayMode = () => (process.env.RAZORPAY_KEY_ID?.startsWith("rzp_live_") ? "live" : "test");
const BASE = () => process.env.RAZORPAY_API_BASE || "https://api.razorpay.com/v1";
const auth = () => `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64")}`;

async function rp<T>(path: string, body: unknown): Promise<T> {
  if (!razorpayConfigured()) throw new Error("Razorpay not connected (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET)");
  // Real money needs an explicit owner decision: live keys can only create plans/subscriptions/links with RAZORPAY_ALLOW_LIVE=1.
  if (razorpayMode() === "live" && process.env.RAZORPAY_ALLOW_LIVE !== "1") throw new Error("Live Razorpay keys are blocked until the owner sets RAZORPAY_ALLOW_LIVE=1");
  const res = await fetch(`${BASE()}${path}`, { method: "POST", signal: AbortSignal.timeout(15000), headers: { authorization: auth(), "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string; code?: string } };
  if (!res.ok) throw new Error(`Razorpay ${res.status}: ${json.error?.description ?? json.error?.code ?? "error"}`);
  return json;
}

const PERIOD: Record<string, { period: string; interval: number }> = { monthly: { period: "monthly", interval: 1 }, quarterly: { period: "monthly", interval: 3 }, yearly: { period: "yearly", interval: 1 } };

export async function createRazorpayPlan(p: { name: string; amountPaise: number; period: string }) {
  const r = await rp<{ id: string }>("/plans", { ...PERIOD[p.period], item: { name: p.name, amount: p.amountPaise, currency: "INR" } });
  return r.id;
}
export async function createRazorpaySubscription(p: { planRazorpayId: string; totalCount: number; clientId: string; subscriptionId: string }) {
  return rp<{ id: string; short_url: string; status: string }>("/subscriptions", { plan_id: p.planRazorpayId, total_count: p.totalCount, customer_notify: razorpayMode() === "live" ? 1 : 0,
    notes: { client_id: p.clientId, growth_os_subscription: p.subscriptionId } });
}
export async function createPaymentLink(p: { amountPaise: number; description: string; invoiceId: string; customer: { name: string; email?: string | null; contact?: string | null }; expireBy?: number }) {
  return rp<{ id: string; short_url: string; status: string }>("/payment_links", { amount: p.amountPaise, currency: "INR", description: p.description, reference_id: p.invoiceId,
    customer: { name: p.customer.name, ...(p.customer.email ? { email: p.customer.email } : {}), ...(p.customer.contact ? { contact: p.customer.contact } : {}) },
    // Test mode never asks Razorpay to SMS/email anyone; live mode notifies the customer as usual.
    notify: { sms: razorpayMode() === "live" && Boolean(p.customer.contact), email: razorpayMode() === "live" && Boolean(p.customer.email) }, reminder_enable: razorpayMode() === "live", notes: { growth_os_invoice: p.invoiceId },
    ...(p.expireBy ? { expire_by: p.expireBy } : {}) });
}

type RzEvent = { event?: string; payload?: { subscription?: { entity?: { id?: string; status?: string; current_end?: number } };
  payment_link?: { entity?: { id?: string; status?: string } }; payment?: { entity?: { id?: string; amount?: number; status?: string; error_description?: string } } } };

/** Receipt line for a recurring charge; carries the Razorpay payment id so a charge is recorded once even if Razorpay re-sends it under a new event id. */
export const chargeDescription = (planName: string, paymentId: string) => `${planName}: subscription payment (${paymentId})`.slice(0, 300);
const SUB_STATUS = new Set(["created", "authenticated", "active", "pending", "halted", "cancelled", "completed", "paused", "expired"]);
const LINK_STATUS: Record<string, string> = { paid: "paid", partially_paid: "partially_paid", expired: "expired", cancelled: "cancelled" };

/** Applies a verified webhook exactly once (idempotent on X-Razorpay-Event-Id). */
export async function processRazorpayEvent(eventId: string, e: RzEvent): Promise<{ applied: boolean; result: string }> {
  return asSystem(async (tx) => {
    const [ins] = await tx<{ id: string }[]>`insert into agency.billing_events (provider_event_id, event, payload) values (${eventId}, ${e.event ?? "unknown"}, ${tx.json(e as never)})
      on conflict (provider_event_id) do nothing returning id`;
    if (!ins) return { applied: false, result: "duplicate" };
    let result = "ignored", agencyId: string | null = null;
    const sub = e.payload?.subscription?.entity, link = e.payload?.payment_link?.entity;
    if (e.event?.startsWith("subscription.") && sub?.id && sub.status && SUB_STATUS.has(sub.status)) {
      const rows = await tx<{ agency_id: string }[]>`update agency.client_subscriptions set status = ${sub.status},
          current_end = ${sub.current_end ? new Date(sub.current_end * 1000) : null} where razorpay_subscription_id = ${sub.id} returning agency_id`;
      result = rows.length ? `subscription → ${sub.status}` : "unknown subscription"; agencyId = rows[0]?.agency_id ?? null;
      // Each successful charge (first and renewals) becomes a paid invoice, so revenue and receipts show in Billing.
      const pay = e.payload?.payment?.entity;
      if (e.event === "subscription.charged" && rows.length && pay?.id && (pay.amount ?? 0) >= 100) {
        const [s] = await tx<{ agency_id: string; client_id: string; plan: string }[]>`select s.agency_id, s.client_id, p.name as plan from agency.client_subscriptions s
          join agency.billing_plans p on p.id = s.plan_id where s.razorpay_subscription_id = ${sub.id} limit 1`;
        const desc = chargeDescription(s.plan, pay.id);
        const [dup] = await tx`select 1 from agency.invoices where agency_id = ${s.agency_id} and description = ${desc}`;
        if (!dup) await tx`insert into agency.invoices (agency_id, client_id, description, amount_paise, status, paid_at) values (${s.agency_id}, ${s.client_id}, ${desc}, ${pay.amount!}, 'paid', now())`;
        result += dup ? " · charge already recorded" : ` · charge ₹${(pay.amount! / 100).toFixed(2)} recorded`;
      }
    } else if (e.event?.startsWith("payment_link.") && link?.id && link.status && LINK_STATUS[link.status]) {
      const st = LINK_STATUS[link.status];
      const rows = await tx<{ agency_id: string }[]>`update agency.invoices set status = ${st}, paid_at = ${st === "paid" ? tx`now()` : tx`paid_at`}
        where razorpay_payment_link_id = ${link.id} returning agency_id`;
      result = rows.length ? `invoice → ${st}` : "unknown payment link"; agencyId = rows[0]?.agency_id ?? null;
    } else if (e.event === "payment.failed") {
      result = `payment failed: ${e.payload?.payment?.entity?.error_description ?? "unknown"}`;
    }
    await tx`update agency.billing_events set result = ${result}, agency_id = ${agencyId} where id = ${ins.id}`;
    if (result.startsWith("unknown")) log.warn("razorpay.webhook", { event: e.event, result });
    return { applied: true, result };
  });
}


/** Cancels at the end of the paid cycle (the client keeps access until then). Razorpay then sends subscription.cancelled. */
export async function cancelRazorpaySubscription(razorpaySubscriptionId: string) {
  if (!/^sub_[A-Za-z0-9]+$/.test(razorpaySubscriptionId)) throw new Error("Invalid Razorpay subscription id");
  return rp<{ id: string; status: string }>(`/subscriptions/${razorpaySubscriptionId}/cancel`, { cancel_at_cycle_end: 1 });
}
