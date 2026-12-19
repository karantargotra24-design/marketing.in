import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { freeChat, freeFallbackModel, GROQ_FALLBACK_MODEL } from "./freeAi";

const ok = (model: string) => new Response(JSON.stringify({ model, choices: [{ message: { content: "hi" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
const err = (status: number) => new Response(JSON.stringify({ error: { message: "x" } }), { status });

describe("freeFallbackModel", () => {
  it("falls back to the light Groq model by default", () => {
    expect(freeFallbackModel("openai/gpt-oss-120b", {})).toBe(GROQ_FALLBACK_MODEL);
    expect(freeFallbackModel(GROQ_FALLBACK_MODEL, {})).toBeNull();
  });
  it("is off on other hosts, when one model is pinned, or when switched off", () => {
    expect(freeFallbackModel("m", { FREE_AI_BASE_URL: "https://example.com/v1" })).toBeNull();
    expect(freeFallbackModel("m", { FREE_AI_MODEL: "pinned" })).toBeNull();
    expect(freeFallbackModel("m", { FREE_AI_FALLBACK_MODEL: "off" })).toBeNull();
    expect(freeFallbackModel("m", { FREE_AI_FALLBACK_MODEL: "other-model" })).toBe("other-model");
  });
});

describe("freeChat fallback", () => {
  const fetchMock = vi.fn();
  beforeEach(() => { vi.stubGlobal("fetch", fetchMock); vi.stubEnv("FREE_AI_API_KEY", "test-key"); fetchMock.mockReset(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("retries once on the fallback model after a rate limit", async () => {
    fetchMock.mockResolvedValueOnce(err(429)).mockResolvedValueOnce(ok(GROQ_FALLBACK_MODEL));
    const r = await freeChat("sys", [{ role: "user", content: "q" }], { model: "free:openai/gpt-oss-120b" });
    expect(r.ok).toBe(true);
    expect(r.ok && r.model).toBe(GROQ_FALLBACK_MODEL);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).model).toBe(GROQ_FALLBACK_MODEL);
  });
  it("does not retry a rejected key", async () => {
    fetchMock.mockResolvedValueOnce(err(401));
    const r = await freeChat("sys", [{ role: "user", content: "q" }], { model: "free:openai/gpt-oss-120b" });
    expect(r.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("returns the original error when the fallback also fails", async () => {
    fetchMock.mockResolvedValueOnce(err(429)).mockResolvedValueOnce(err(429));
    const r = await freeChat("sys", [{ role: "user", content: "q" }], { model: "free:openai/gpt-oss-120b" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/limit reached/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("makes no call when no key is set", async () => {
    vi.stubEnv("FREE_AI_API_KEY", "");
    const r = await freeChat("sys", [], { model: "free:x" });
    expect(r.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
