import "server-only";
import { postJsonSafely } from "./safeFetch";
import { MIN_SECRET_LENGTH, outboundSecret, signedHeaders } from "./webhookSigning";

export type SendResult = { status: "ok" | "failed" | "skipped"; detail: string };

export const UNSIGNED_REFUSED = `Not sent: OUTBOUND_WEBHOOK_SECRET is not set (${MIN_SECRET_LENGTH}+ characters). Webhooks are only ever sent signed.`;

/**
 * Signed outbound webhook. Refuses to send without a signing secret (never sends unsigned).
 * The exact bytes that are signed are the bytes sent; see webhookSigning.ts for the header format.
 */
export async function sendWebhook(url: string, payload: unknown, env: Record<string, string | undefined> = process.env): Promise<SendResult> {
  const secret = outboundSecret(env);
  if (!secret) return { status: "failed", detail: UNSIGNED_REFUSED };
  const raw = JSON.stringify(payload);
  const r = await postJsonSafely(url, raw, signedHeaders(secret, raw));
  return { status: r.ok ? "ok" : "failed", detail: r.detail };
}
