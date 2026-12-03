import crypto from "node:crypto";

/**
 * Outbound webhook signing (Stripe-style, replay-resistant):
 *   X-ScapeOS-Timestamp: <unix seconds>
 *   X-ScapeOS-Signature: v1=<hex HMAC-SHA256(secret, `${timestamp}.${rawBody}`)>
 *   X-ScapeOS-Webhook-Id: <uuid>  (receivers can de-duplicate)
 * Receivers must verify against the raw request body and reject timestamps older than 5 minutes.
 */
export const MIN_SECRET_LENGTH = 32;
export const SIGNATURE_TOLERANCE_SEC = 300;

export function outboundSecret(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.OUTBOUND_WEBHOOK_SECRET?.trim();
  return s && s.length >= MIN_SECRET_LENGTH ? s : null;
}

export function signPayload(secret: string, timestamp: number, rawBody: string): string {
  return `v1=${crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
}

export function signedHeaders(secret: string, rawBody: string, now = Date.now()): Record<string, string> {
  const ts = Math.floor(now / 1000);
  return { "x-scapeos-timestamp": String(ts), "x-scapeos-signature": signPayload(secret, ts, rawBody), "x-scapeos-webhook-id": crypto.randomUUID() };
}

export type VerifyResult = { ok: true } | { ok: false; reason: "missing_headers" | "bad_timestamp" | "expired" | "bad_signature" };

/** Receiver-side check (also used by the built-in verification endpoint). Constant-time compare. */
export function verifySignature(secret: string, timestampHeader: string | null, signatureHeader: string | null, rawBody: string, now = Date.now()): VerifyResult {
  if (!timestampHeader || !signatureHeader) return { ok: false, reason: "missing_headers" };
  if (!/^\d{9,11}$/.test(timestampHeader)) return { ok: false, reason: "bad_timestamp" };
  const ts = Number(timestampHeader);
  if (Math.abs(now / 1000 - ts) > SIGNATURE_TOLERANCE_SEC) return { ok: false, reason: "expired" };
  const expected = Buffer.from(signPayload(secret, ts, rawBody));
  const given = Buffer.from(signatureHeader.trim());
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return { ok: false, reason: "bad_signature" };
  return { ok: true };
}
