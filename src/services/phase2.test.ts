import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { mapGoogleRow, mapMetaRow, rollup } from "./adsMapping";

describe("ads mapping", () => {
  const meta = { date_start: "2026-11-27", campaign_id: "1", campaign_name: "SUV Dec", adset_id: "11", adset_name: "Jammu 25-45", ad_id: "111", ad_name: "Reel A",
    spend: "1200.50", impressions: "18000", clicks: "310",
    actions: [{ action_type: "lead", value: "7" }, { action_type: "onsite_conversion.lead_grouped", value: "7" }, { action_type: "link_click", value: "300" }],
    action_values: [{ action_type: "omni_purchase", value: "0" }] };
  it("maps Meta insights without double-counting leads", () => {
    const r = mapMetaRow(meta);
    expect(r).toMatchObject({ date: "2026-11-27", spend: 1200.5, impressions: 18000, clicks: 310, leads: 7, revenue: 0 });
  });
  it("maps Google Ads searchStream rows (micros → ₹)", () => {
    const r = mapGoogleRow({ campaign: { id: "9", name: "Search Brand" }, adGroup: { id: "99", name: "Exact" }, adGroupAd: { ad: { id: "999" } },
      segments: { date: "2026-11-27" }, metrics: { costMicros: "2345670000", impressions: "4000", clicks: "210", conversions: 6.5, conversionsValue: 120000 } });
    expect(r).toMatchObject({ spend: 2345.67, impressions: 4000, clicks: 210, leads: 7, conversions: 6.5, revenue: 120000, adName: "Ad 999" });
  });
  it("rolls ad rows up to ad set and campaign per day", () => {
    const a = mapMetaRow(meta), b = { ...mapMetaRow(meta), adId: "112", adName: "Reel B", spend: 100, leads: 1 };
    const { campaigns, adsets, ads } = rollup([a, b]);
    expect(ads).toHaveLength(2); expect(adsets).toHaveLength(1); expect(campaigns).toHaveLength(1);
    expect(campaigns[0]).toMatchObject({ spend: 1300.5, leads: 8, externalId: "1" });
    expect(adsets[0].parentExternalId).toBe("1");
  });
});

import { whatsappPolicy } from "./messaging";
import { callPolicy, withinCallingHours } from "./voice";
import { subscriptionAllowsPortal } from "./billing";

describe("WhatsApp policy", () => {
  const base = { phone: "9876543210", whatsapp_opt_in: true, whatsapp_opted_out_at: null, last_inbound_whatsapp_at: null };
  it("templates need opt-in; opt-out always wins", () => {
    expect(whatsappPolicy(base, "template")).toBeNull();
    expect(whatsappPolicy({ ...base, whatsapp_opt_in: false }, "template")).toMatch(/opt-in/);
    expect(whatsappPolicy({ ...base, whatsapp_opted_out_at: new Date() }, "template")).toMatch(/opted out/);
  });
  it("free text only inside the 24h window", () => {
    const now = Date.now();
    expect(whatsappPolicy({ ...base, last_inbound_whatsapp_at: new Date(now - 3600e3) }, "text", now)).toBeNull();
    expect(whatsappPolicy({ ...base, last_inbound_whatsapp_at: new Date(now - 25 * 3600e3) }, "text", now)).toMatch(/24-hour/);
    expect(whatsappPolicy({ ...base, phone: "123" }, "template")).toMatch(/phone/);
  });
});
describe("voice policy", () => {
  const ready = { status: "ready", provider_agent_id: "agent_1" };
  const noonIst = new Date("2026-11-30T06:30:00Z"); // 12:00 IST
  it("needs consent, an approved agent and calling hours", () => {
    expect(callPolicy({ phone: "9876543210", call_consent: true }, ready, noonIst)).toBeNull();
    expect(callPolicy({ phone: "9876543210", call_consent: false }, ready, noonIst)).toMatch(/consent/);
    expect(callPolicy({ phone: "9876543210", call_consent: true }, { ...ready, status: "draft" }, noonIst)).toMatch(/approved/);
    expect(withinCallingHours(new Date("2026-11-30T16:30:00Z"))).toBe(false); // 22:00 IST
  });
});
describe("billing access", () => {
  it("only gates the portal when required", () => {
    expect(subscriptionAllowsPortal(false, [])).toBe(true);
    expect(subscriptionAllowsPortal(true, ["halted"])).toBe(false);
    expect(subscriptionAllowsPortal(true, ["cancelled", "active"])).toBe(true);
  });
});
