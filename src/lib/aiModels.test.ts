import { describe, expect, it } from "vitest";
import { AI_MODEL_IDS, DEFAULT_AGENT_MODEL, DEFAULT_MODEL, providerOf, supportsServerFallback } from "./aiModels";

describe("AI model choices", () => {
  it("sends the refusal fallback only to models that support it", () => {
    expect(supportsServerFallback("claude-opus-5-5")).toBe(true);
    expect(supportsServerFallback("claude-sonnet-5-5")).toBe(true);
    expect(supportsServerFallback("claude-haiku-5-5")).toBe(false);
  });
  it("defaults are free open-source models (no Anthropic credits needed)", () => {
    expect(providerOf(DEFAULT_MODEL)).toBe("free_ai");
    expect(DEFAULT_AGENT_MODEL.lead_qualifier).toBe("free:llama-3.1-8b-instant");
    expect(AI_MODEL_IDS).toContain(DEFAULT_AGENT_MODEL.lead_qualifier);
    expect(AI_MODEL_IDS).toContain(DEFAULT_MODEL);
  });
  it("routes models to their provider", () => {
    expect(providerOf("claude-haiku-5-5")).toBe("anthropic");
    expect(providerOf("free:openai/gpt-oss-120b")).toBe("free_ai");
  });
});
