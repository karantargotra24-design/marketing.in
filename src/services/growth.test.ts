import { describe, expect, it } from "vitest";
import { scoreLead } from "./scoring";
import { matches, pickRoundRobin, actionSchema, automationSchema } from "./automationRules";
import { recommend, campaignKpis } from "./recommendations";
import { parseCsv, toCsv, mapHeaders, METRIC_ALIASES, parseDay, normaliseSource, toNumber, csvCell } from "./csv";
import { templateForIndustry, PIPELINES } from "./pipelines";
import { formatINRCompact } from "@/lib/format";

const now = new Date("2026-11-29T10:00:00Z");

describe("scoreLead", () => {
  it("rates a fresh referral with phone, budget and interest as hot", () => {
    const r = scoreLead({ source: "referral", phone: "+91 98765 43210", budget: 800000, interest: "Creta SX", email: "a@b.in",
      createdAt: new Date(now.getTime() - 3600e3), engagements: 2, callOutcomes: ["interested"] }, now);
    expect(r.grade).toBe("hot");
    expect(r.reasons.some((x) => x.label === "Valid phone number")).toBe(true);
  });
  it("penalises stale and not-interested leads and clamps at 0", () => {
    const r = scoreLead({ source: "other", createdAt: new Date(now.getTime() - 20 * 864e5), stageKind: "open", callOutcomes: ["wrong_number", "not_interested"] }, now);
    expect(r.score).toBe(0);
    expect(r.grade).toBe("cold");
  });
  it("adds buying-timeline, high-value and repeat-enquiry points from form answers", () => {
    const base = { source: "meta_ads", phone: "+919596850576", interest: "PPF", createdAt: new Date(now.getTime() - 3600e3) };
    const week = scoreLead({ ...base, custom: { timeline: "This week", ppf_coverage: "Full-body PPF" }, tags: ["repeat-enquiry"] }, now);
    expect(week.reasons.map((r) => r.label)).toEqual(expect.arrayContaining(["Ready to buy this week", "High-value requirement", "Enquired more than once"]));
    expect(week.grade).toBe("hot");
    expect(scoreLead({ ...base, custom: { timeline: "Within 15 days" } }, now).reasons.some((r) => r.label === "Buying within 15 days" && r.points === 12)).toBe(true);
    expect(scoreLead({ ...base, custom: { timeline: "Within 30 days" } }, now).reasons.some((r) => r.points === 5 && r.label.includes("30"))).toBe(true);
    const exploring = scoreLead({ ...base, custom: { timeline: "Just exploring", car_type: "Sedan or hatchback" } }, now);
    expect(exploring.reasons.some((r) => /buy|High-value/.test(r.label))).toBe(false);
  });
  it("zeroes lost leads", () => {
    expect(scoreLead({ source: "referral", phone: "9876543210", createdAt: now, stageKind: "lost" }, now).score).toBe(0);
  });
});

describe("automation conditions", () => {
  it("ANDs conditions with numeric and list operators", () => {
    const facts = { source: "meta_ads", score: 72, tags: ["vip"], city: "Jammu" };
    expect(matches([{ field: "source", op: "eq", value: "META_ADS" }, { field: "score", op: "gte", value: "70" }], facts)).toBe(true);
    expect(matches([{ field: "tags", op: "contains", value: "vip" }, { field: "city", op: "in", value: "jammu, srinagar" }], facts)).toBe(true);
    expect(matches([{ field: "score", op: "lt", value: "50" }], facts)).toBe(false);
    expect(matches([], facts)).toBe(true);
  });
  it("round robin picks the least-loaded staff member", () => {
    expect(pickRoundRobin([{ id: "a", assignedToday: 3, name: "A" }, { id: "b", assignedToday: 1, name: "B" }])).toBe("b");
    expect(pickRoundRobin([])).toBeNull();
  });
  it("rejects http webhooks and empty action lists", () => {
    expect(actionSchema.safeParse({ type: "send_webhook", url: "http://x.com" }).success).toBe(false);
    expect(automationSchema.safeParse({ name: "x", clientId: null, trigger: "lead.created", conditions: [], actions: [], enabled: true }).success).toBe(false);
  });
});

describe("recommendations", () => {
  it("flags zero-lead spend and scales the best performer", () => {
    const recs = recommend([
      { id: "1", name: "Bad", platform: "meta", status: "active", spend: 5000, impressions: 20000, clicks: 100, leads: 0, conversions: 0, revenue: 0 },
      { id: "2", name: "Good", platform: "meta", status: "active", spend: 3000, impressions: 30000, clicks: 600, leads: 30, conversions: 0, revenue: 0 },
      { id: "3", name: "Pricey", platform: "google", status: "active", spend: 9000, impressions: 10000, clicks: 300, leads: 6, conversions: 0, revenue: 0 },
    ]);
    expect(recs[0].title).toBe("Spending with no leads");
    expect(recs.some((r) => r.campaign === "Good" && r.severity === "low")).toBe(true);
    expect(recs.some((r) => r.campaign === "Pricey" && r.title.startsWith("Cost per lead"))).toBe(true);
  });
  it("computes KPIs without dividing by zero", () => {
    expect(campaignKpis({ spend: 100, impressions: 0, clicks: 0, leads: 0, revenue: 0 }).cpl).toBeNull();
  });
});

describe("csv", () => {
  it("round-trips quotes, commas and newlines", () => {
    const text = toCsv(["a", "b"], [["x, y", 'he said "hi"'], ["line\nbreak", 2]]);
    expect(parseCsv(text)).toEqual([["a", "b"], ["x, y", 'he said "hi"'], ["line\nbreak", "2"]]);
  });
  it("neutralises formula injection", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
  });
  it("maps Meta Ads Manager export headers", () => {
    const m = mapHeaders(["Campaign name", "Reporting starts", "Amount spent (INR)", "Impressions", "Link clicks", "Results"], METRIC_ALIASES);
    expect(m).toMatchObject({ campaign: 0, date: 1, spend: 2, impressions: 3, clicks: 4, leads: 5 });
  });
  it("parses dates, numbers and sources", () => {
    expect(parseDay("05/11/2026")).toBe("2026-11-05");
    expect(parseDay("2026-11-5")).toBe("2026-11-05");
    expect(parseDay("nope")).toBeNull();
    expect(toNumber("₹1,23,456.50")).toBe(123456.5);
    expect(normaliseSource("Facebook Lead Ad")).toBe("meta_ads");
    expect(normaliseSource("CarDekho")).toBe("marketplace");
  });
});

describe("pipelines and formatting", () => {
  it("picks the dealership pipeline for car businesses", () => {
    expect(templateForIndustry("Car dealership")).toBe("automotive");
    expect(PIPELINES.automotive.stages.find((s) => s.kind === "won")?.key).toBe("booked");
  });
  it("formats rupees in lakh/crore", () => {
    expect(formatINRCompact(250000)).toBe("₹2.5L");
    expect(formatINRCompact(12000000)).toBe("₹1.2Cr");
  });
});

import { canMovePost } from "./contentFlow";
describe("content flow", () => {
  it("only allows posting after approval", () => {
    expect(canMovePost("draft", "published")).toBe(false);
    expect(canMovePost("approved", "published")).toBe(true);
    expect(canMovePost("in_review", "approved")).toBe(true);
  });
});
