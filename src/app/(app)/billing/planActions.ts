"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asSystem, asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireOwner } from "@/services/auth";
import { cancelRazorpaySubscription, createRazorpayPlan, razorpayConfigured, razorpayMode } from "@/services/billing";
import { isProviderDisabled } from "@/integrations/state";
import { LIMIT_KEYS, MODULE_KEYS, STARTER_PLANS } from "@/lib/entitlements";
import { fail, ok, type ActionState } from "@/lib/actionState";
import { log } from "@/lib/log";

/** Super Admin only (server-side check + RLS): plan catalogue, plan assignment, per-client overrides, suspension. Every change is audited. */

const razorpayReady = async (agencyId: string) => razorpayConfigured() && !(await isProviderDisabled(agencyId, "razorpay"));

/** Module checkboxes: name="f_<module>" = "on". */
const readFeatures = (fd: FormData) => Object.fromEntries(MODULE_KEYS.map((k) => [k, fd.get(`f_${k}`) === "on"]));
/** Limit inputs: name="l_<limit>"; blank = unlimited (plans) / plan default (overrides); "unlimited" = no limit. */
function readLimits(fd: FormData, blankMeans: "unlimited" | "inherit"): { ok: true; limits: Record<string, number | null> } | { ok: false; error: string } {
  const out: Record<string, number | null> = {};
  for (const k of LIMIT_KEYS) {
    const raw = String(fd.get(`l_${k}`) ?? "").trim().toLowerCase();
    if (raw === "") { if (blankMeans === "unlimited") out[k] = null; continue; }
    if (raw === "unlimited" || raw === "∞") { out[k] = null; continue; }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 1_000_000) return { ok: false, error: `Limit "${k.replace("_", " ")}" must be a whole number, or blank` };
    out[k] = n;
  }
  return { ok: true, limits: out };
}

const planSchema = z.object({
  id: z.string().uuid().or(z.literal("")).optional(),
  name: z.string().trim().min(1, "Name the plan").max(120),
  tier: z.enum(["trial", "starter", "growth", "professional", "enterprise", "custom"]),
  description: z.string().trim().max(500).optional().default(""),
  amount: z.coerce.number().min(0, "Price can't be negative").max(1e8).transform((r) => Math.round(r * 100)),
  period: z.enum(["monthly", "quarterly", "yearly"]),
  trialDays: z.coerce.number().int().min(0).max(365),
  graceDays: z.coerce.number().int().min(0).max(90),
  expiredPolicy: z.enum(["read_only", "locked"]),
});

export async function savePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const p = planSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const lim = readLimits(fd, "unlimited");
  if (!lim.ok) return fail(lim.error);
  const d = p.data, features = readFeatures(fd);
  const fields = { name: d.name, tier: d.tier, description: d.description || null, trial_days: d.trialDays, grace_days: d.graceDays, expired_policy: d.expiredPolicy };
  if (d.id) {
    const r = await asUser(u.userId, async (tx) => {
      const [cur] = await tx<{ razorpay_plan_id: string | null; amount_paise: number; period: string }[]>`select razorpay_plan_id, amount_paise, period from agency.billing_plans where id = ${d.id!}`;
      if (!cur) return "Plan not found";
      // Razorpay plans can't change price; a synced plan keeps its price (create a new plan for a new price).
      const priceChange = cur.razorpay_plan_id && (cur.amount_paise !== d.amount || cur.period !== d.period);
      await tx`update agency.billing_plans set ${tx(fields)}, features = ${tx.json(features)}, limits = ${tx.json(lim.limits)}
        ${cur.razorpay_plan_id ? tx`` : tx`, amount_paise = ${d.amount}, period = ${d.period}`} where id = ${d.id!}`;
      await audit(tx, u, "billing.plan.update", "billing_plan", d.id!, { features, limits: lim.limits, tier: d.tier });
      return priceChange ? "price-locked" : null;
    });
    if (r && r !== "price-locked") return fail(r);
    revalidatePath("/billing"); revalidatePath("/clients");
    return ok(r === "price-locked" ? "Saved. Price unchanged: this plan is in Razorpay, so create a new plan for a new price." : "Plan saved. Clients on this plan get the change immediately.");
  }
  let rzId: string | null = null;
  if (d.amount > 0 && await razorpayReady(u.agencyId)) {
    try { rzId = await createRazorpayPlan({ name: d.name, amountPaise: d.amount, period: d.period }); }
    catch (e) { await log.error("billing.plan", e, { agencyId: u.agencyId }); return fail(e instanceof Error ? e.message : "Razorpay error"); }
  }
  await asUser(u.userId, async (tx) => {
    const [r] = await tx<{ id: string }[]>`insert into agency.billing_plans ${tx({ ...fields, agency_id: u.agencyId, amount_paise: d.amount, period: d.period, razorpay_plan_id: rzId })} returning id`;
    await tx`update agency.billing_plans set features = ${tx.json(features)}, limits = ${tx.json(lim.limits)} where id = ${r.id}`;
    await audit(tx, u, "billing.plan.create", "billing_plan", r.id, { synced: Boolean(rzId), tier: d.tier });
  });
  revalidatePath("/billing");
  return ok(rzId ? `Plan created (also in Razorpay ${razorpayMode()} mode)` : d.amount === 0 ? "Free plan created" : "Plan created (not in Razorpay yet: connect Razorpay to collect recurring payments)");
}

/** Plans made before Razorpay was connected exist only here; this creates each active paid one in Razorpay so it can be sold as a subscription. */
export async function syncPlansToRazorpayAction(): Promise<ActionState> {
  const u = await requireOwner();
  if (!(await razorpayReady(u.agencyId))) return fail("Connect Razorpay first (keys set and switched on in Integrations)");
  const plans = await asUser(u.userId, (tx) => tx<{ id: string; name: string; amount_paise: number; period: string }[]>`
    select id, name, amount_paise, period from agency.billing_plans where active and amount_paise >= 100 and razorpay_plan_id is null order by amount_paise`);
  if (!plans.length) return ok("All paid plans are already in Razorpay");
  let done = 0;
  for (const p of plans) {
    try {
      const rzId = await createRazorpayPlan({ name: p.name, amountPaise: Number(p.amount_paise), period: p.period });
      await asUser(u.userId, async (tx) => {
        await tx`update agency.billing_plans set razorpay_plan_id = ${rzId} where id = ${p.id} and razorpay_plan_id is null`;
        await audit(tx, u, "billing.plan.sync", "billing_plan", p.id, { mode: razorpayMode() });
      });
      done++;
    } catch (e) {
      await log.error("billing.plan.sync", e, { agencyId: u.agencyId, plan: p.id });
      revalidatePath("/billing");
      return fail(`${done} synced; "${p.name}" failed: ${e instanceof Error ? e.message : "Razorpay error"}`);
    }
  }
  revalidatePath("/billing");
  return ok(`${done} plan${done === 1 ? "" : "s"} created in Razorpay (${razorpayMode()} mode). Prices are now fixed; make a new plan to change one.`);
}

/** One click: the suggested Free Trial / Starter / Growth / Professional / Enterprise catalogue (editable afterwards). Local only. */
export async function createStarterPlansAction(): Promise<void> {
  const u = await requireOwner();
  await asUser(u.userId, async (tx) => {
    const existing = new Set((await tx<{ tier: string }[]>`select tier from agency.billing_plans where active`).map((r) => r.tier));
    for (const p of STARTER_PLANS) {
      if (existing.has(p.tier)) continue;
      const features = Object.fromEntries(MODULE_KEYS.map((k) => [k, (p.features as readonly string[]).includes(k)]));
      const [r] = await tx<{ id: string }[]>`insert into agency.billing_plans (agency_id, name, tier, description, amount_paise, period, trial_days)
        values (${u.agencyId}, ${p.name}, ${p.tier}, ${p.description}, ${p.amountRupees * 100}, ${p.period}, ${p.trialDays}) returning id`;
      await tx`update agency.billing_plans set features = ${tx.json(features)}, limits = ${tx.json(p.limits)} where id = ${r.id}`;
      await audit(tx, u, "billing.plan.create", "billing_plan", r.id, { template: p.tier });
    }
  });
  revalidatePath("/billing");
}

export async function archivePlanAction(fd: FormData): Promise<void> {
  const u = await requireOwner();
  const id = z.string().uuid().parse(fd.get("id"));
  const active = fd.get("active") === "true";
  await asUser(u.userId, async (tx) => {
    await tx`update agency.billing_plans set active = ${active} where id = ${id}`;
    await audit(tx, u, active ? "billing.plan.restore" : "billing.plan.archive", "billing_plan", id); // existing subscribers keep their plan
  });
  revalidatePath("/billing");
}

// ---------- per client ----------

const assignSchema = z.object({
  clientId: z.string().uuid(), planId: z.string().uuid(), mode: z.enum(["trial", "active"]),
  trialDays: z.coerce.number().int().min(1).max(365).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).optional(),
});

/** Assign a plan without Razorpay: a free trial, or an active plan paid offline / complimentary. Replaces the client's current manual plan (upgrade/downgrade). */
export async function assignPlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const p = assignSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail("Choose a plan and how to start it");
  const d = p.data;
  const r = await asUser(u.userId, async (tx) => {
    const [plan] = await tx<{ name: string; trial_days: number }[]>`select name, trial_days from agency.billing_plans where id = ${d.planId} and active`;
    if (!plan) return { error: "Plan not found or archived" };
    const [c] = await tx`select 1 from agency.clients where id = ${d.clientId}`;
    if (!c) return { error: "Client not found" };
    const [rz] = await tx`select 1 from agency.client_subscriptions where client_id = ${d.clientId} and source = 'razorpay' and status in ('active','authenticated','pending')`;
    if (rz) return { error: "This client has a live Razorpay subscription. Cancel it first (below), then assign the new plan." };
    const days = d.trialDays ?? (plan.trial_days || 14);
    const end = d.mode === "trial" ? new Date(Date.now() + days * 864e5) : d.endDate ? new Date(`${d.endDate}T23:59:59+05:30`) : null;
    if (end && end <= new Date()) return { error: "The end date must be in the future" };
    // Supersede the previous manual plan (its record stays for history).
    await tx`update agency.client_subscriptions set status = 'cancelled', current_end = least(coalesce(current_end, now()), now())
      where client_id = ${d.clientId} and source = 'manual' and status in ('active','trialing')`;
    const [s] = await tx<{ id: string }[]>`insert into agency.client_subscriptions (agency_id, client_id, plan_id, source, status, current_end, created_by)
      values (${u.agencyId}, ${d.clientId}, ${d.planId}, 'manual', ${d.mode === "trial" ? "trialing" : "active"}, ${end}, ${u.userId}) returning id`;
    await audit(tx, u, "entitlement.plan.assign", "client", d.clientId, { plan: plan.name, mode: d.mode, until: end?.toISOString() ?? null, subscription: s.id });
    return { plan: plan.name, end };
  });
  if ("error" in r) return fail(r.error!);
  revalidatePath(`/clients/${d.clientId}`); revalidatePath("/billing");
  return ok(`${r.plan} ${d.mode === "trial" ? "trial started" : "assigned"}${r.end ? ` until ${r.end.toISOString().slice(0, 10)}` : ""}. The client's access changed immediately.`);
}

export async function cancelSubscriptionAction(fd: FormData): Promise<void> {
  const u = await requireOwner();
  const id = z.string().uuid().parse(fd.get("id"));
  const [s] = await asSystem((tx) => tx<{ client_id: string; source: string; razorpay_subscription_id: string | null; agency_id: string }[]>`
    select client_id, source, razorpay_subscription_id, agency_id from agency.client_subscriptions where id = ${id}`);
  if (!s || s.agency_id !== u.agencyId) throw new Error("Subscription not found");
  if (s.source === "razorpay" && s.razorpay_subscription_id) {
    await cancelRazorpaySubscription(s.razorpay_subscription_id); // access continues to the end of the paid cycle; the webhook records the final status
    await asUser(u.userId, async (tx) => {
      await tx`update agency.client_subscriptions set cancel_at_period_end = true where id = ${id}`;
      await audit(tx, u, "entitlement.subscription.cancel", "client_subscription", id, { source: "razorpay", at: "cycle_end" });
    });
  } else {
    await asUser(u.userId, async (tx) => {
      await tx`update agency.client_subscriptions set status = 'cancelled', current_end = case when status = 'trialing' then now() else current_end end where id = ${id}`;
      await audit(tx, u, "entitlement.subscription.cancel", "client_subscription", id, { source: "manual" });
    });
  }
  revalidatePath(`/clients/${s.client_id}`); revalidatePath("/billing");
}

const overrideSchema = z.object({ clientId: z.string().uuid(), expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")), note: z.string().trim().max(500) });

/** Per-module override: "plan" (follow the plan), "on" or "off". Limits: blank = plan's limit. */
export async function saveOverrideAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const p = overrideSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail("Check the override form");
  const lim = readLimits(fd, "inherit");
  if (!lim.ok) return fail(lim.error);
  const features: Record<string, boolean> = {};
  for (const k of MODULE_KEYS) { const v = fd.get(`o_${k}`); if (v === "on") features[k] = true; else if (v === "off") features[k] = false; }
  const expires = p.data.expiresOn ? new Date(`${p.data.expiresOn}T23:59:59+05:30`) : null;
  if (expires && expires <= new Date()) return fail("The override end date must be in the future");
  const empty = !Object.keys(features).length && !Object.keys(lim.limits).length;
  await asUser(u.userId, async (tx) => {
    if (empty) await tx`delete from agency.client_entitlements where client_id = ${p.data.clientId}`;
    else await tx`insert into agency.client_entitlements (client_id, agency_id, features, limits, expires_at, note, updated_by)
      values (${p.data.clientId}, ${u.agencyId}, ${tx.json(features)}, ${tx.json(lim.limits)}, ${expires}, ${p.data.note || null}, ${u.userId})
      on conflict (client_id) do update set features = excluded.features, limits = excluded.limits, expires_at = excluded.expires_at, note = excluded.note, updated_by = excluded.updated_by`;
    await audit(tx, u, empty ? "entitlement.override.clear" : "entitlement.override.set", "client", p.data.clientId, { features, limits: lim.limits, expires: expires?.toISOString() ?? null, note: p.data.note || null });
  });
  revalidatePath(`/clients/${p.data.clientId}`);
  return ok(empty ? "Override removed: the client follows the plan again" : "Override saved. It applies immediately.");
}

export async function setClientAccessAction(fd: FormData): Promise<void> {
  const u = await requireOwner();
  const id = z.string().uuid().parse(fd.get("clientId"));
  const status = z.enum(["active", "suspended"]).parse(fd.get("status"));
  await asUser(u.userId, async (tx) => {
    await tx`update agency.clients set access_status = ${status} where id = ${id}`;
    await audit(tx, u, status === "suspended" ? "client.suspend" : "client.reactivate", "client", id);
  });
  revalidatePath(`/clients/${id}`); revalidatePath("/billing");
}
