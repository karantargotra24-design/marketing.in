import "server-only";
import crypto from "node:crypto";
import { hasEnv } from "@/lib/env";
import { postJsonSafely } from "./safeFetch";

export type SendResult = { status: "ok" | "failed" | "skipped"; detail: string };

/** WhatsApp Cloud API (Meta) template message. Needs an approved template in WhatsApp Manager. */
export async function sendWhatsAppTemplate(toPhone: string | null, template: string, language: string): Promise<SendResult> {
  if (!hasEnv("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID")) return { status: "skipped", detail: "WhatsApp not connected (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID)" };
  const digits = (toPhone ?? "").replace(/\D/g, "");
  if (digits.length < 10) return { status: "failed", detail: "Lead has no valid phone number" };
  const to = digits.length === 10 ? `91${digits}` : digits;
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST", signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: template, language: { code: language } } }),
    });
    return res.ok ? { status: "ok", detail: `Sent to +${to.slice(0, 4)}…` } : { status: "failed", detail: `WhatsApp API HTTP ${res.status}` };
  } catch { return { status: "failed", detail: "Could not reach WhatsApp API" }; }
}

/** Transactional email through Resend. */
export async function sendEmail(to: string | null, subject: string, text: string): Promise<SendResult> {
  if (!hasEnv("RESEND_API_KEY", "EMAIL_FROM")) return { status: "skipped", detail: "Email not connected (RESEND_API_KEY, EMAIL_FROM)" };
  if (!to) return { status: "failed", detail: "Lead has no email address" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }),
    });
    return res.ok ? { status: "ok", detail: "Email accepted by Resend" } : { status: "failed", detail: `Resend HTTP ${res.status}` };
  } catch { return { status: "failed", detail: "Could not reach Resend" }; }
}

/** Signed outbound webhook. Receivers verify X-ScapeOS-Signature = HMAC-SHA256(body, OUTBOUND_WEBHOOK_SECRET). */
export async function sendWebhook(url: string, payload: unknown): Promise<SendResult> {
  const body = payload;
  const secret = process.env.OUTBOUND_WEBHOOK_SECRET;
  const headers: Record<string, string> = {};
  if (secret) headers["x-scapeos-signature"] = crypto.createHmac("sha256", secret).update(JSON.stringify(body)).digest("hex");
  const r = await postJsonSafely(url, body, headers);
  return { status: r.ok ? "ok" : "failed", detail: r.detail };
}
