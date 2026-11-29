import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readServerEnv } from "./env";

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
});
