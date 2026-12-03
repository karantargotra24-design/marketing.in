/**
 * Feature entitlements: what a client may use, decided by the Super Admin.
 * Pure and unit-tested. The server (src/services/entitlements.ts) loads the rows and every gate goes through resolveAccess().
 *
 * Order of rules:
 *   1. Suspended client → nothing except Billing (so they can pay). Data is kept.
 *   2. Plan modules/limits, from the client's current subscription.
 *   3. Subscription state: active / trial / grace (full plan) → expired (plan's policy: read-only or locked).
 *   4. Super Admin override on top (until its expiry date), audited.
 *   No subscription and none required → "Unmanaged": the access every client had before plans existed.
 */

export type ModuleKey = keyof typeof MODULES;
export const MODULES = {
  reports: { label: "Performance reports", group: "Client portal", kind: "view", detail: "Leads, conversions, spend and CPL in the client portal" },
  traffic: { label: "Website traffic (GA4)", group: "Client portal", kind: "view", detail: "GA4 visitors and sources in reports" },
  appointments: { label: "Appointments", group: "Client portal", kind: "view", detail: "Upcoming test drives, visits and meetings in the portal" },
  leads: { label: "Lead list", group: "Client portal", kind: "view", detail: "The client sees their own leads and their stage" },
  content: { label: "Content approvals", group: "Client portal", kind: "action", detail: "Client reviews and approves posts" },
  lead_forms: { label: "Lead forms & landing pages", group: "Lead generation", kind: "action", detail: "Hosted forms that create leads" },
  automations: { label: "Automations", group: "Automation & AI", kind: "action", detail: "Workflows that run on this client's leads" },
  ai: { label: "AI lead qualification", group: "Automation & AI", kind: "action", detail: "Claude scores and summarises leads" },
  whatsapp: { label: "WhatsApp messaging", group: "Communication", kind: "action", detail: "Templates and replies to this client's leads" },
  email: { label: "Email messaging", group: "Communication", kind: "action", detail: "Emails to this client's leads" },
  voice: { label: "AI voice calls", group: "Communication", kind: "action", detail: "ElevenLabs calls to consenting leads" },
  ads_sync: { label: "Ads sync (Meta / Google)", group: "Marketing", kind: "action", detail: "Daily campaign data from the ad platforms" },
} as const satisfies Record<string, { label: string; group: string; kind: "view" | "action"; detail: string }>;
export const MODULE_KEYS = Object.keys(MODULES) as ModuleKey[];

export type LimitKey = keyof typeof LIMITS;
export const LIMITS = {
  portal_users: { label: "Client portal logins", enforced: "hard" },
  lead_forms: { label: "Lead forms", enforced: "hard" },
  automations: { label: "Automations", enforced: "hard" },
  monthly_leads: { label: "Leads per month", enforced: "soft" }, // never drops a lead: shown as usage and flagged when exceeded
} as const satisfies Record<string, { label: string; enforced: "hard" | "soft" }>;
export const LIMIT_KEYS = Object.keys(LIMITS) as LimitKey[];

/** What every client had before plans existed. Used for clients with no plan assigned (nothing is taken away by this release). */
export const UNMANAGED_FEATURES: ModuleKey[] = ["reports", "traffic", "appointments", "content", "lead_forms", "automations", "ai", "whatsapp", "email", "voice", "ads_sync"];

export type PlanRow = { id: string; name: string; tier: string; features: Record<string, unknown>; limits: Record<string, unknown>; grace_days: number; expired_policy: "read_only" | "locked"; amount_paise: number; period: string };
export type SubRow = { id: string; status: string; source: "razorpay" | "manual"; current_end: Date | null; cancel_at_period_end: boolean; created_at: Date };
export type OverrideRow = { features: Record<string, unknown>; limits: Record<string, unknown>; expires_at: Date | null; note: string | null } | null;

export type AccessState = "unmanaged" | "active" | "trial" | "grace" | "expired" | "no_plan" | "suspended";
export type Access = {
  state: AccessState;
  /** Plain-language reason, shown to the Super Admin (preview) and, simplified, to the client. */
  reason: string;
  planName: string | null;
  features: Record<ModuleKey, boolean>;
  /** null = unlimited */
  limits: Record<LimitKey, number | null>;
  overrideActive: boolean;
  /** Paid-through / trial end, when known. */
  until: Date | null;
};

const LIVE = new Set(["active", "authenticated", "trialing"]);
const DAY = 864e5;

function bools(src: Record<string, unknown> | undefined): Partial<Record<ModuleKey, boolean>> {
  const out: Partial<Record<ModuleKey, boolean>> = {};
  for (const k of MODULE_KEYS) if (typeof src?.[k] === "boolean") out[k] = src[k] as boolean;
  return out;
}
function nums(src: Record<string, unknown> | undefined): Partial<Record<LimitKey, number | null>> {
  const out: Partial<Record<LimitKey, number | null>> = {};
  for (const k of LIMIT_KEYS) {
    const v = src?.[k];
    if (v === null) out[k] = null;
    else if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[k] = Math.floor(v);
  }
  return out;
}
const allModules = (on: boolean) => Object.fromEntries(MODULE_KEYS.map((k) => [k, on])) as Record<ModuleKey, boolean>;
const unlimited = () => Object.fromEntries(LIMIT_KEYS.map((k) => [k, null])) as Record<LimitKey, number | null>;

/** The subscription that decides access: the newest live one, else the newest of any status. */
export function currentSubscription(subs: SubRow[]): SubRow | null {
  const byNewest = [...subs].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  return byNewest.find((s) => LIVE.has(s.status)) ?? byNewest[0] ?? null;
}

/** Subscription state at `now`, ignoring overrides. */
export function subscriptionState(sub: SubRow, plan: Pick<PlanRow, "grace_days">, now: Date): { state: "active" | "trial" | "grace" | "expired"; reason: string; until: Date | null } {
  const end = sub.current_end ? new Date(sub.current_end) : null;
  const graceEnd = end ? new Date(+end + plan.grace_days * DAY) : null;
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  if (sub.status === "trialing") {
    if (!end || end > now) return { state: "trial", reason: end ? `Free trial until ${fmt(end)}` : "Free trial", until: end };
    return { state: "expired", reason: `Trial ended ${fmt(end)}`, until: end };
  }
  if (sub.status === "active" || sub.status === "authenticated") {
    // Razorpay keeps current_end up to date on every charge; a manual subscription runs until its end date (if any) plus grace.
    if (!end || end > now) return { state: "active", reason: sub.cancel_at_period_end && end ? `Active, cancels on ${fmt(end)}` : "Subscription active", until: end };
    if (graceEnd && graceEnd > now) return { state: "grace", reason: `Renewal overdue since ${fmt(end)}: grace period until ${fmt(graceEnd)}`, until: end };
    return { state: "expired", reason: `Subscription ended ${fmt(end)}`, until: end };
  }
  if (sub.status === "pending" || sub.status === "halted") {
    // Payment failed and Razorpay is retrying (pending) or gave up (halted): keep access through the grace period.
    if (graceEnd && graceEnd > now) return { state: "grace", reason: `Payment failed: grace period until ${fmt(graceEnd)}`, until: end };
    return { state: "expired", reason: "Payment failed and the grace period is over", until: end };
  }
  if (sub.status === "cancelled" || sub.status === "completed" || sub.status === "paused" || sub.status === "expired") {
    // Cancelled subscriptions keep access until the end of the period that was paid for.
    if (end && end > now) return { state: "active", reason: `${sub.status === "paused" ? "Paused" : "Cancelled"}: access until ${fmt(end)}`, until: end };
    return { state: "expired", reason: `Subscription ${sub.status}`, until: end };
  }
  // created: waiting for the client to authorise the Razorpay mandate.
  return { state: "expired", reason: "Waiting for the client to complete the subscription payment", until: end };
}

export function resolveAccess(input: {
  client: { access_status: string; portal_requires_subscription: boolean };
  subs: SubRow[];
  plans: Map<string, PlanRow> | Record<string, PlanRow>;
  subPlanId: (s: SubRow) => string;
  override: OverrideRow;
  now?: Date;
}): Access {
  const now = input.now ?? new Date();
  const getPlan = (id: string) => (input.plans instanceof Map ? input.plans.get(id) : input.plans[id]) ?? null;
  const ov = input.override && (!input.override.expires_at || new Date(input.override.expires_at) > now) ? input.override : null;

  if (input.client.access_status === "suspended") {
    return { state: "suspended", reason: "Account suspended by the agency", planName: null, features: allModules(false), limits: { ...unlimited(), portal_users: 0, lead_forms: 0, automations: 0 }, overrideActive: false, until: null };
  }

  const sub = currentSubscription(input.subs);
  const plan = sub ? getPlan(input.subPlanId(sub)) : null;
  let base: Access;
  if (!sub || !plan) {
    if (input.client.portal_requires_subscription) {
      base = { state: "no_plan", reason: "No subscription yet (this client must subscribe before using the portal)", planName: null, features: allModules(false), limits: unlimited(), overrideActive: false, until: null };
    } else {
      const f = allModules(false); for (const k of UNMANAGED_FEATURES) f[k] = true;
      base = { state: "unmanaged", reason: "No plan assigned: standard access (assign a plan to control features)", planName: null, features: f, limits: unlimited(), overrideActive: false, until: null };
    }
  } else {
    const st = subscriptionState(sub, plan, now);
    const planFeatures = { ...allModules(false), ...bools(plan.features) };
    const planLimits = { ...unlimited(), ...nums(plan.limits) };
    if (st.state !== "expired") base = { state: st.state, reason: st.reason, planName: plan.name, features: planFeatures, limits: planLimits, overrideActive: false, until: st.until };
    else if (plan.expired_policy === "read_only") {
      // Keep what the client can look at; stop everything that acts or costs money.
      const f = allModules(false);
      for (const k of MODULE_KEYS) f[k] = planFeatures[k] && MODULES[k].kind === "view";
      base = { state: "expired", reason: `${st.reason}: read-only until renewed`, planName: plan.name, features: f, limits: planLimits, overrideActive: false, until: st.until };
    } else {
      base = { state: "expired", reason: `${st.reason}: access locked until renewed`, planName: plan.name, features: allModules(false), limits: planLimits, overrideActive: false, until: st.until };
    }
  }

  if (!ov) return base;
  return { ...base, features: { ...base.features, ...bools(ov.features) }, limits: { ...base.limits, ...nums(ov.limits) }, overrideActive: true,
    reason: `${base.reason} · Super Admin override${ov.expires_at ? ` until ${new Date(ov.expires_at).toISOString().slice(0, 10)}` : ""}` };
}

/** Monthly value of a plan in paise (for MRR). */
export const monthlyPaise = (p: Pick<PlanRow, "amount_paise" | "period">) => Math.round(p.amount_paise / (p.period === "yearly" ? 12 : p.period === "quarterly" ? 3 : 1));

/** Suggested starting catalogue. Prices and contents are suggestions the Super Admin edits freely. */
export const STARTER_PLANS: { name: string; tier: string; amountRupees: number; period: "monthly"; trialDays: number; description: string; features: ModuleKey[]; limits: Partial<Record<LimitKey, number>> }[] = [
  { name: "Free Trial", tier: "trial", amountRupees: 0, period: "monthly", trialDays: 14, description: "14 days to try the portal and lead forms",
    features: ["reports", "appointments", "leads", "lead_forms"], limits: { portal_users: 1, lead_forms: 1, automations: 0, monthly_leads: 100 } },
  { name: "Starter", tier: "starter", amountRupees: 4999, period: "monthly", trialDays: 0, description: "Reporting, lead forms and email",
    features: ["reports", "traffic", "appointments", "leads", "lead_forms", "email"], limits: { portal_users: 2, lead_forms: 3, automations: 3, monthly_leads: 500 } },
  { name: "Growth", tier: "growth", amountRupees: 9999, period: "monthly", trialDays: 0, description: "Adds WhatsApp, automations, content approvals and ads sync",
    features: ["reports", "traffic", "appointments", "leads", "content", "lead_forms", "automations", "whatsapp", "email", "ads_sync"], limits: { portal_users: 5, lead_forms: 10, automations: 15, monthly_leads: 2000 } },
  { name: "Professional", tier: "professional", amountRupees: 19999, period: "monthly", trialDays: 0, description: "Adds AI lead qualification and voice",
    features: MODULE_KEYS, limits: { portal_users: 15, lead_forms: 30, automations: 50, monthly_leads: 10000 } },
  { name: "Enterprise", tier: "enterprise", amountRupees: 39999, period: "monthly", trialDays: 0, description: "Everything, no limits",
    features: MODULE_KEYS, limits: {} },
];
