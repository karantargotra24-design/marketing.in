import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const posted: { body: unknown; headers: Record<string, string> }[] = [];
vi.mock("./safeFetch", () => ({ postJsonSafely: vi.fn(async (_url: string, body: unknown, headers: Record<string, string>) => { posted.push({ body, headers }); return { ok: true, status: 200, detail: "HTTP 200" }; }) }));
import { outboundSecret, signedHeaders, signPayload, verifySignature } from "./webhookSigning";
import { sendWebhook, UNSIGNED_REFUSED } from "./channels";

const SECRET = "x".repeat(20) + "secret-for-tests-0123456789";
const NOW = 1_796_000_000_000;

describe("outbound webhook signing", () => {
  it("requires a secret of at least 32 characters", () => {
    expect(outboundSecret({})).toBeNull();
    expect(outboundSecret({ OUTBOUND_WEBHOOK_SECRET: "short" })).toBeNull();
    expect(outboundSecret({ OUTBOUND_WEBHOOK_SECRET: SECRET })).toBe(SECRET);
  });
  it("signature = v1= HMAC-SHA256(secret, `${ts}.${body}`), matching an independent computation", () => {
    const body = '{"a":1}';
    const expected = crypto.createHmac("sha256", SECRET).update(`1796000000.${body}`).digest("hex");
    expect(signPayload(SECRET, 1796000000, body)).toBe(`v1=${expected}`);
  });
  it("valid signature verifies", () => {
    const body = JSON.stringify({ lead: { name: "Test" } });
    const h = signedHeaders(SECRET, body, NOW);
    expect(verifySignature(SECRET, h["x-scapeos-timestamp"], h["x-scapeos-signature"], body, NOW)).toEqual({ ok: true });
    expect(h["x-scapeos-webhook-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
  it("rejects a tampered body, wrong secret, missing headers, stale or malformed timestamps", () => {
    const body = '{"amount":100}';
    const h = signedHeaders(SECRET, body, NOW);
    const ts = h["x-scapeos-timestamp"], sig = h["x-scapeos-signature"];
    expect(verifySignature(SECRET, ts, sig, '{"amount":999}', NOW)).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifySignature("y".repeat(40), ts, sig, body, NOW)).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifySignature(SECRET, null, sig, body, NOW)).toEqual({ ok: false, reason: "missing_headers" });
    expect(verifySignature(SECRET, ts, null, body, NOW)).toEqual({ ok: false, reason: "missing_headers" });
    expect(verifySignature(SECRET, ts, sig, body, NOW + 301_000)).toEqual({ ok: false, reason: "expired" }); // replay after 5 min
    expect(verifySignature(SECRET, "abc", sig, body, NOW)).toEqual({ ok: false, reason: "bad_timestamp" });
    expect(verifySignature(SECRET, ts, "v1=00", body, NOW)).toEqual({ ok: false, reason: "bad_signature" });
  });
});

describe("sendWebhook", () => {
  it("never sends unsigned: refuses without a secret and makes no request", async () => {
    posted.length = 0;
    const r = await sendWebhook("https://example.com/hook", { a: 1 }, {});
    expect(r).toEqual({ status: "failed", detail: UNSIGNED_REFUSED });
    expect(posted).toHaveLength(0);
  });
  it("sends the exact signed bytes; the signature verifies on the receiver side; the secret is not in the request", async () => {
    posted.length = 0;
    const r = await sendWebhook("https://example.com/hook", { event: "lead.created", lead: { name: "Asha" } }, { OUTBOUND_WEBHOOK_SECRET: SECRET });
    expect(r.status).toBe("ok");
    const { body, headers } = posted[0];
    expect(typeof body).toBe("string");
    expect(verifySignature(SECRET, headers["x-scapeos-timestamp"], headers["x-scapeos-signature"], body as string)).toEqual({ ok: true });
    expect(JSON.stringify(posted)).not.toContain(SECRET);
  });
});
