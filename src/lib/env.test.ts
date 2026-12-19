import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readServerEnv, withoutAiGateway } from "./env";

describe("readServerEnv", () => {
  it("lists missing settings", () => {
    const r = readServerEnv({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.missing).toEqual(["DATABASE_URL", "SESSION_SECRET (32+ characters)"]);
  });
  it("rejects a short session secret", () => {
    expect(readServerEnv({ DATABASE_URL: "postgres://x", SESSION_SECRET: "short" }).ok).toBe(false);
  });
  it("marks cookies secure on https", () => {
    const r = readServerEnv({ DATABASE_URL: "postgres://x", SESSION_SECRET: "x".repeat(32), APP_URL: "https://os.scapemedia.in" });
    expect(r.ok && r.env.secureCookies).toBe(true);
  });

  it("refuses development values in production", () => {
    const r = readServerEnv({ NODE_ENV: "production", DATABASE_URL: "postgres://x", SESSION_SECRET: "local-dev-only-change-me-0123456789abcdef", APP_URL: "http://x" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.missing.join()).toMatch(/development value.*APP_URL/);
  });
});

describe("withoutAiGateway", () => {
  const injected = { ANTHROPIC_API_KEY: "nf-token", ANTHROPIC_BASE_URL: "https://x.netlify.app/.netlify/ai", FREE_AI_API_KEY: "gsk_own" };
  it("drops credentials Netlify's AI Gateway injected (billed to Netlify credits), keeps everything else", () => {
    expect(withoutAiGateway(injected)).toEqual({ FREE_AI_API_KEY: "gsk_own" });
    expect(injected.ANTHROPIC_API_KEY).toBe("nf-token"); // input untouched
  });
  it("keeps an owner-set key, a custom base URL, and the gateway when explicitly allowed", () => {
    expect(withoutAiGateway({ ANTHROPIC_API_KEY: "sk-ant-own" })).toEqual({ ANTHROPIC_API_KEY: "sk-ant-own" });
    const proxy = { ANTHROPIC_API_KEY: "sk-ant-own", ANTHROPIC_BASE_URL: "https://proxy.example.com/ai" };
    expect(withoutAiGateway(proxy)).toBe(proxy);
    const allowed = { ...injected, ALLOW_NETLIFY_AI_GATEWAY: "1" };
    expect(withoutAiGateway(allowed)).toBe(allowed);
  });
});
