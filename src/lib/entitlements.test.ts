import { describe, expect, it } from "vitest";
import { MODULE_KEYS, monthlyPaise, resolveAccess, subscriptionState, type PlanRow, type SubRow } from "./entitlements";

const now = new Date("2026-12-10T12:00:00Z");
const day = (n: number) => new Date(+now + n * 864e5);
const plan = (p: Partial<PlanRow> = {}): PlanRow => ({ id: "p1", name: "Growth", tier: "growth", amount_paise: 999900, period: "monthly", grace_days: 7, expired_policy: "read_only",
  features: { reports: true, leads: true, content: true, automations: true, whatsapp: true }, limits: { portal_users: 3, lead_forms: 2 }, ...p });
const sub = (s: Partial<SubRow> = {}): SubRow => ({ id: "s1", status: "active", source: "manual", current_end: day(20), cancel_at_period_end: false, created_at: day(-10), ...s });
const client = { access_status: "active", portal_requires_subscription: false };
const run = (o: { subs?: SubRow[]; p?: PlanRow; override?: Parameters<typeof resolveAccess>[0]["override"]; c?: typeof client }) =>
  resolveAccess({ client: o.c ?? client, subs: o.subs ?? [sub()], plans: { p1: o.p ?? plan() }, subPlanId: () => "p1", override: o.override ?? null, now });

describe("resolveAccess", () => {
  it("active plan: only the plan's modules, with its limits", () => {
    const a = run({});
    expect(a.state).toBe("active");
    expect(a.features.reports).toBe(true);
    expect(a.features.ai).toBe(false);
    expect(a.features.voice).toBe(false);
    expect(a.limits.portal_users).toBe(3);
    expect(a.limits.monthly_leads).toBeNull(); // not set = unlimited
  });
  it("no plan and none required: standard (pre-plans) access, new Lead list module stays off", () => {
    const a = run({ subs: [] });
    expect(a.state).toBe("unmanaged");
    expect(a.features.reports && a.features.content && a.features.appointments).toBe(true);
    expect(a.features.leads).toBe(false);
  });
  it("no plan but subscription required: everything off", () => {
    const a = run({ subs: [], c: { ...client, portal_requires_subscription: true } });
    expect(a.state).toBe("no_plan");
    expect(MODULE_KEYS.some((k) => a.features[k])).toBe(false);
  });
  it("suspended client: everything off even with an active plan and an override", () => {
    const a = run({ c: { ...client, access_status: "suspended" }, override: { features: { reports: true }, limits: {}, expires_at: null, note: null } });
    expect(a.state).toBe("suspended");
    expect(MODULE_KEYS.some((k) => a.features[k])).toBe(false);
    expect(a.limits.portal_users).toBe(0);
  });
  it("renewal overdue inside grace: full plan; after grace: read-only keeps view modules only", () => {
    expect(run({ subs: [sub({ current_end: day(-3) })] }).state).toBe("grace");
    const a = run({ subs: [sub({ current_end: day(-8) })] });
    expect(a.state).toBe("expired");
    expect(a.features.reports && a.features.leads).toBe(true); // view
    expect(a.features.content || a.features.automations || a.features.whatsapp).toBe(false); // actions stop
  });
  it("expired with the 'locked' policy: everything off, data untouched", () => {
    const a = run({ subs: [sub({ current_end: day(-30) })], p: plan({ expired_policy: "locked" }) });
    expect(a.state).toBe("expired");
    expect(MODULE_KEYS.some((k) => a.features[k])).toBe(false);
  });
  it("trial: full plan until the trial end, then expired", () => {
    expect(run({ subs: [sub({ status: "trialing", current_end: day(5) })] }).state).toBe("trial");
    expect(run({ subs: [sub({ status: "trialing", current_end: day(-1) })] }).state).toBe("expired");
  });
  it("payment failed (halted): grace from the period end, then expired", () => {
    expect(run({ subs: [sub({ source: "razorpay", status: "halted", current_end: day(-2) })] }).state).toBe("grace");
    expect(run({ subs: [sub({ source: "razorpay", status: "halted", current_end: day(-10) })] }).state).toBe("expired");
  });
  it("cancelled keeps access until the paid period ends", () => {
    expect(run({ subs: [sub({ status: "cancelled", current_end: day(4) })] }).state).toBe("active");
    expect(run({ subs: [sub({ status: "cancelled", current_end: day(-1) })] }).state).toBe("expired");
  });
  it("Razorpay subscription not yet authorised gives no access", () => {
    expect(run({ subs: [sub({ source: "razorpay", status: "created", current_end: null })] }).state).toBe("expired");
  });
  it("the newest live subscription decides (upgrade replaces an old one)", () => {
    const a = run({ subs: [sub({ id: "old", status: "cancelled", current_end: day(-40), created_at: day(-60) }), sub({ id: "new", created_at: day(-1) })] });
    expect(a.state).toBe("active");
  });
  it("override adds/removes modules and changes limits; expired override is ignored", () => {
    const o = { features: { ai: true, reports: false }, limits: { portal_users: 10, lead_forms: null }, expires_at: day(3), note: "pilot" };
    const a = run({ override: o });
    expect(a.overrideActive).toBe(true);
    expect(a.features.ai).toBe(true);
    expect(a.features.reports).toBe(false);
    expect(a.limits.portal_users).toBe(10);
    expect(a.limits.lead_forms).toBeNull();
    const b = run({ override: { ...o, expires_at: day(-1) } });
    expect(b.overrideActive).toBe(false);
    expect(b.features.ai).toBe(false);
  });
  it("ignores junk in stored JSON", () => {
    const a = run({ p: plan({ features: { reports: "yes", hack: true, leads: true }, limits: { portal_users: -5, lead_forms: "9", automations: 2.7 } }) });
    expect(a.features.reports).toBe(false);
    expect(a.features.leads).toBe(true);
    expect((a.features as Record<string, boolean>).hack).toBeUndefined();
    expect(a.limits.portal_users).toBeNull();
    expect(a.limits.lead_forms).toBeNull();
    expect(a.limits.automations).toBe(2);
  });
});

describe("helpers", () => {
  it("subscriptionState: active manual subscription with no end date never expires", () => {
    expect(subscriptionState(sub({ current_end: null }), plan(), now).state).toBe("active");
  });
  it("monthly value for MRR", () => {
    expect(monthlyPaise({ amount_paise: 1200000, period: "yearly" })).toBe(100000);
    expect(monthlyPaise({ amount_paise: 300000, period: "quarterly" })).toBe(100000);
  });
});
