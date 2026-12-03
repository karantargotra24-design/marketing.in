import { describe, expect, it } from "vitest";
import { AI_MODEL_IDS, DEFAULT_AGENT_MODEL, supportsServerFallback } from "./aiModels";

describe("AI model choices", () => {
  it("sends the refusal fallback only to models that support it", () => {
    expect(supportsServerFallback("claude-opus-5-5")).toBe(true);
    expect(supportsServerFallback("claude-sonnet-5-5")).toBe(true);
    expect(supportsServerFallback("claude-haiku-5-5")).toBe(false);
  });
  it("lead scoring defaults to the cheapest listed model", () => {
    expect(DEFAULT_AGENT_MODEL.lead_qualifier).toBe("claude-haiku-5-5");
    expect(AI_MODEL_IDS).toContain(DEFAULT_AGENT_MODEL.lead_qualifier);
  });
});
