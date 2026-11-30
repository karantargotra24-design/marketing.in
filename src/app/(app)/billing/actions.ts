"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireOwner, requireStaff } from "@/services/auth";
import { createPaymentLink, createRazorpayPlan, createRazorpaySubscription, razorpayConfigured } from "@/services/billing";
import { log } from "@/lib/log";
import { isProviderDisabled } from "@/integrations/state";

/** Keys present and not switched off in Integrations. */
const razorpayReady = async (agencyId: string) => razorpayConfigured() && !(await isProviderDisabled(agencyId, "razorpay"));
import { fail, ok, type ActionState } from "@/lib/actionState";

const rupees = z.coerce.number().min(1, "Amount must be at least ₹1").max(1e8).transform((r) => Math.round(r * 100));

export async function createPlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const p = z.object({ name: z.string().trim().min(1).max(120), amount: rupees, period: z.enum(["monthly", "quarterly", "yearly"]) }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  let rzId: string | null = null;
  if (await razorpayReady(u.agencyId)) {
    try { rzId = await createRazorpayPlan({ name: p.data.name, amountPaise: p.data.amount, period: p.data.period }); }
    catch (e) { await log.error("billing.plan", e, { agencyId: u.agencyId }); return fail(e instanceof Error ? e.message : "Razorpay error"); }
  }
  await asUser(u.userId, async (tx) => {
    const [r] = await tx<{ id: string }[]>`insert into agency.billing_plans (agency_id, name, amount_paise, period, razorpay_plan_id) values (${u.agencyId}, ${p.data.name}, ${p.data.amount}, ${p.data.period}, ${rzId}) returning id`;
    await audit(tx, u, "billing.plan.create", "billing_plan", r.id, { synced: Boolean(rzId) });
  });
  revalidatePath("/billing");
  return ok(rzId ? "Plan created in Razorpay" : "Plan saved locally (not synced: Razorpay not connected)");
}

export async function createSubscriptionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = z.object({ clientId: z.string().uuid(), planId: z.string().uuid(), months: z.coerce.number().int().min(1).max(120) }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail("Choose a client, plan and duration");
  if (!(await razorpayReady(u.agencyId))) return fail("Subscriptions need Razorpay connected and switched on (Integrations)");
  const res = await asUser(u.userId, async (tx) => {
    const [plan] = await tx<{ razorpay_plan_id: string | null; period: string }[]>`select razorpay_plan_id, period from agency.billing_plans where id = ${p.data.planId}`;
    if (!plan?.razorpay_plan_id) return "Plan is not synced to Razorpay. Recreate it after connecting Razorpay.";
    const [sub] = await tx<{ id: string }[]>`insert into agency.client_subscriptions (agency_id, client_id, plan_id) values (${u.agencyId}, ${p.data.clientId}, ${p.data.planId}) returning id`;
    const count = Math.max(1, Math.round(p.data.months / (plan.period === "yearly" ? 12 : plan.period === "quarterly" ? 3 : 1)));
    const rz = await createRazorpaySubscription({ planRazorpayId: plan.razorpay_plan_id, totalCount: count, clientId: p.data.clientId, subscriptionId: sub.id });
    await tx`update agency.client_subscriptions set razorpay_subscription_id = ${rz.id}, short_url = ${rz.short_url}, status = ${rz.status} where id = ${sub.id}`;
    await audit(tx, u, "billing.subscription.create", "client_subscription", sub.id);
    return null;
  }).catch(async (e) => { await log.error("billing.subscription", e, { agencyId: u.agencyId }); return e instanceof Error ? e.message : "Error"; });
  revalidatePath("/billing");
  return res ? fail(res) : ok("Subscription created. Share the authorisation link with the client.");
}

export async function createInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = z.object({ clientId: z.string().uuid(), description: z.string().trim().min(1).max(300), amount: rupees, dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")) }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const rzReady = await razorpayReady(u.agencyId);
  const res = await asUser(u.userId, async (tx) => {
    const [c] = await tx<{ name: string; phone: string | null }[]>`select name, phone from agency.clients where id = ${p.data.clientId}`;
    const [inv] = await tx<{ id: string }[]>`insert into agency.invoices (agency_id, client_id, description, amount_paise, due_date) values (${u.agencyId}, ${p.data.clientId}, ${p.data.description}, ${p.data.amount}, ${p.data.dueDate || null}) returning id`;
    await audit(tx, u, "billing.invoice.create", "invoice", inv.id, { amount_paise: p.data.amount });
    if (!rzReady) return "saved";
    const link = await createPaymentLink({ amountPaise: p.data.amount, description: p.data.description, invoiceId: inv.id, customer: { name: c.name, contact: c.phone },
      expireBy: p.data.dueDate ? Math.floor(new Date(`${p.data.dueDate}T23:59:59+05:30`).getTime() / 1000) : undefined });
    await tx`update agency.invoices set razorpay_payment_link_id = ${link.id}, short_url = ${link.short_url}, status = 'issued' where id = ${inv.id}`;
    return "linked";
  }).catch(async (e) => { await log.error("billing.invoice", e, { agencyId: u.agencyId }); return `error:${e instanceof Error ? e.message : "Error"}`; });
  revalidatePath("/billing");
  if (res.startsWith("error:")) return fail(res.slice(6));
  return ok(res === "linked" ? "Payment link created" : "Invoice saved as draft (Razorpay not connected: no payment link)");
}

export async function markInvoiceAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const status = z.enum(["paid", "cancelled", "issued"]).parse(fd.get("status"));
  await asUser(u.userId, async (tx) => {
    await tx`update agency.invoices set status = ${status}, paid_at = ${status === "paid" ? tx`now()` : tx`paid_at`} where id = ${id} and razorpay_payment_link_id is null`;
    await audit(tx, u, "billing.invoice.manual_status", "invoice", id, { status });
  });
  revalidatePath("/billing");
}
