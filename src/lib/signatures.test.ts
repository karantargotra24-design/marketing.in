import { describe, expect, it } from "vitest";
import { sign, verifyElevenLabs, verifyMeta, verifyRazorpay, verifySvix } from "./signatures";

const body = JSON.stringify({ hello: "world", n: 1 });
describe("webhook signatures", () => {
  it("Meta: accepts valid, rejects tampered or wrong secret", () => {
    const h = sign.meta(body, "app-secret");
    expect(verifyMeta(body, h, "app-secret")).toBe(true);
    expect(verifyMeta(body + " ", h, "app-secret")).toBe(false);
    expect(verifyMeta(body, h, "other")).toBe(false);
    expect(verifyMeta(body, null, "app-secret")).toBe(false);
  });
  it("Razorpay", () => {
    expect(verifyRazorpay(body, sign.razorpay(body, "s"), "s")).toBe(true);
    expect(verifyRazorpay(body, sign.razorpay(body, "s"), "t")).toBe(false);
  });
  it("Svix (Resend) with timestamp tolerance", () => {
    const secret = "whsec_" + Buffer.from("super-secret-key").toString("base64");
    const ts = "1764400000";
    const sig = sign.svix("msg_1", ts, body, secret);
    expect(verifySvix(body, { id: "msg_1", timestamp: ts, signature: `v1,bogus ${sig}` }, secret, 1764400010)).toBe(true);
    expect(verifySvix(body, { id: "msg_1", timestamp: ts, signature: sig }, secret, 1764400000 + 600)).toBe(false);
    expect(verifySvix(body, { id: "msg_2", timestamp: ts, signature: sig }, secret, 1764400010)).toBe(false);
  });
  it("ElevenLabs with timestamp tolerance", () => {
    const h = sign.elevenlabs("1764400000", body, "wh");
    expect(verifyElevenLabs(body, h, "wh", 1764400100)).toBe(true);
    expect(verifyElevenLabs(body, h, "wh", 1764400000 + 4000)).toBe(false);
    expect(verifyElevenLabs(body, h, "nope", 1764400100)).toBe(false);
  });
});
