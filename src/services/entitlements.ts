import "server-only";
import { cache } from "react";
import { asSystem, type Tx } from "@/db/sql";
import { LIMITS, MODULES, resolveAccess, type Access, type LimitKey, type ModuleKey, type OverrideRow, type PlanRow, type SubRow } from "@/lib/entitlements";

/**
 * Server-side entitlement checks. Every gate (portal pages, client actions, messaging, AI, voice, forms, automations, ads sync)
 * calls these, so a hidden button can never be bypassed with a direct request. Reads are privileged (system) but always scoped
 * to one client id that the caller has already authorised.
 */
export async function loadAccess(tx: Tx, clientId: string, now = new Date()): Promise<Access | null> {
  const [c] = await tx<{ access_status: string; portal_requires_subscription: boolean }[]>`
    select access_status, portal_requires_subscription from agency.clients where id = ${clientId}`;
  if (!c) return null;
  const subs = await tx<(SubRow & { plan_id: string })[]>`
    select id, plan_id, status, source, current_end, cancel_at_period_end, created_at from agency.client_subscriptions where client_id = ${clientId}`;
  const plans = subs.length ? await tx<PlanRow[]>`
    select id, name, tier, features, limits, grace_days, expired_policy, amount_paise, period from agency.billing_plans
     where id in ${tx(subs.map((s) => s.plan_id))}` : [];
  const [o] = await tx<NonNullable<OverrideRow>[]>`select features, limits, expires_at, note from agency.client_entitlements where client_id = ${clientId}`;
  return resolveAccess({ client: c, subs, plans: new Map(plans.map((p) => [p.id, p])), subPlanId: (s) => (s as SubRow & { plan_id: string }).plan_id, override: o ?? null, now });
}

/** Per-request cache for pages (one lookup per client per render). */
export const getAccess = cache((clientId: string) => asSystem((tx) => loadAccess(tx, clientId)));

/** null = allowed; otherwise a plain-language reason. */
export async function featureBlock(tx: Tx, clientId: string | null | undefined, feature: ModuleKey): Promise<string | null> {
  if (!clientId) return null; // agency-level work not tied to a client
  const a = await loadAccess(tx, clientId);
  if (!a) return "Client not found";
  return a.features[feature] ? null : lockedMessage(feature, a);
}

export function lockedMessage(feature: ModuleKey, a: Access) {
  if (a.state === "suspended") return `${MODULES[feature].label} is unavailable: this client's account is suspended`;
  if (a.state === "expired" || a.state === "no_plan") return `${MODULES[feature].label} is unavailable: ${a.reason}`;
  return `${MODULES[feature].label} isn't included in this client's plan${a.planName ? ` (${a.planName})` : ""}`;
}

const USAGE: Record<LimitKey, (tx: Tx, clientId: string) => Promise<number>> = {
  portal_users: async (tx, id) => (await tx<{ n: number }[]>`select count(*)::int n from agency.client_users cu join agency.profiles p on p.id = cu.user_id where cu.client_id = ${id} and p.active`)[0].n,
  lead_forms: async (tx, id) => (await tx<{ n: number }[]>`select count(*)::int n from agency.lead_forms where client_id = ${id}`)[0].n,
  automations: async (tx, id) => (await tx<{ n: number }[]>`select count(*)::int n from agency.automations where client_id = ${id}`)[0].n,
  monthly_leads: async (tx, id) => (await tx<{ n: number }[]>`select count(*)::int n from agency.leads where client_id = ${id} and created_at >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`)[0].n,
};

export async function usage(tx: Tx, clientId: string): Promise<Record<LimitKey, number>> {
  const out = {} as Record<LimitKey, number>;
  for (const k of Object.keys(USAGE) as LimitKey[]) out[k] = await USAGE[k](tx, clientId);
  return out;
}

/** Before creating one more of something: null = allowed, else the reason. Soft limits never block. */
export async function limitBlock(tx: Tx, clientId: string, limit: LimitKey): Promise<string | null> {
  const a = await loadAccess(tx, clientId);
  if (!a) return "Client not found";
  const max = a.limits[limit];
  if (max === null || LIMITS[limit].enforced === "soft") return null;
  const used = await USAGE[limit](tx, clientId);
  return used >= max ? `Plan limit reached: ${LIMITS[limit].label} ${used}/${max}. Upgrade the plan or ask the Super Admin to raise the limit.` : null;
}

/** The signed-in client login's workspace and its current access (null when the login isn't linked to a client). */
export async function portalContext(u: { clientIds: string[] }) {
  const clientId = u.clientIds[0];
  if (!clientId) return null;
  const access = await getAccess(clientId);
  return access ? { clientId, access } : null;
}
