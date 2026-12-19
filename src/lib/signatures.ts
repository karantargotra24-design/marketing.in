import crypto from "node:crypto";

const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const hmac = (key: crypto.BinaryLike, data: string, enc: "hex" | "base64") => crypto.createHmac("sha256", key).update(data).digest(enc);

/** Meta (WhatsApp Cloud API / Graph webhooks): X-Hub-Signature-256 = "sha256=" + hex HMAC(app secret, raw body). */
export function verifyMeta(rawBody: string, header: string | null, appSecret: string) {
  if (!header?.startsWith("sha256=")) return false;
  return safeEq(header.slice(7), hmac(appSecret, rawBody, "hex"));
}

/** Razorpay webhooks: X-Razorpay-Signature = hex HMAC(webhook secret, raw body). */
export function verifyRazorpay(rawBody: string, header: string | null, secret: string) {
  return Boolean(header) && safeEq(header!, hmac(secret, rawBody, "hex"));
}

/** Resend (Svix): signs `${svix-id}.${svix-timestamp}.${body}` with base64 key after "whsec_"; 5-minute tolerance. */
export function verifySvix(rawBody: string, h: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, nowSec = Math.floor(Date.now() / 1000)) {
  if (!h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = hmac(key, `${h.id}.${h.timestamp}.${rawBody}`, "base64");
  return h.signature.split(" ").some((s) => { const [v, sig] = s.split(","); return v === "v1" && !!sig && safeEq(sig, expected); });
}

/** ElevenLabs post-call webhook: "ElevenLabs-Signature: t=<ts>,v0=<hex HMAC(secret, `${t}.${body}`)>"; 30-minute tolerance. */
export function verifyElevenLabs(rawBody: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parts.t);
  const given = parts.v0 ?? parts.v1; // public sources disagree on the prefix; the HMAC construction is the same
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > 1800 || !given) return false;
  return safeEq(given, hmac(secret, `${parts.t}.${rawBody}`, "hex"));
}

/** Helpers for tests and outbound signing. */
export const sign = {
  meta: (body: string, secret: string) => `sha256=${hmac(secret, body, "hex")}`,
  razorpay: (body: string, secret: string) => hmac(secret, body, "hex"),
  svix: (id: string, ts: string, body: string, secret: string) => `v1,${hmac(Buffer.from(secret.replace(/^whsec_/, ""), "base64"), `${id}.${ts}.${body}`, "base64")}`,
  elevenlabs: (ts: string, body: string, secret: string) => `t=${ts},v0=${hmac(secret, `${ts}.${body}`, "hex")}`,
};
