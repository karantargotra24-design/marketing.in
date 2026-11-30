import "server-only";
import crypto from "node:crypto";
import { postJsonSafely } from "./safeFetch";

export type SendResult = { status: "ok" | "failed" | "skipped"; detail: string };

/** Signed outbound webhook. Receivers verify X-ScapeOS-Signature = HMAC-SHA256(body, OUTBOUND_WEBHOOK_SECRET). */
export async function sendWebhook(url: string, payload: unknown): Promise<SendResult> {
  const body = payload;
  const secret = process.env.OUTBOUND_WEBHOOK_SECRET;
  const headers: Record<string, string> = {};
  if (secret) headers["x-scapeos-signature"] = crypto.createHmac("sha256", secret).update(JSON.stringify(body)).digest("hex");
  const r = await postJsonSafely(url, body, headers);
  return { status: r.ok ? "ok" : "failed", detail: r.detail };
}
