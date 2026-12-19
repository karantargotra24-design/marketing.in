import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/db/sql", () => ({ asSystem: vi.fn() }));
import { aiDailyLimit, DEFAULT_AI_DAILY_LIMIT, quotaMessage } from "./aiQuota";

describe("AI daily limit", () => {
  it("defaults, overrides and rejects junk", () => {
    expect(aiDailyLimit({})).toBe(DEFAULT_AI_DAILY_LIMIT);
    expect(aiDailyLimit({ AI_DAILY_LIMIT: "50" })).toBe(50);
    expect(aiDailyLimit({ AI_DAILY_LIMIT: "0" })).toBe(0);
    expect(aiDailyLimit({ AI_DAILY_LIMIT: "-3" })).toBe(DEFAULT_AI_DAILY_LIMIT);
    expect(aiDailyLimit({ AI_DAILY_LIMIT: "lots" })).toBe(DEFAULT_AI_DAILY_LIMIT);
  });
  it("blocks at the limit and when paused", () => {
    expect(quotaMessage(199, 200)).toBeNull();
    expect(quotaMessage(200, 200)).toMatch(/Daily AI limit reached/);
    expect(quotaMessage(0, 0)).toMatch(/paused/);
  });
});
