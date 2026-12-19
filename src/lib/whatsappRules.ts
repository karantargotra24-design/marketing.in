/**
 * Pure WhatsApp rules (no I/O, unit-tested): phone normalisation, test/production mode, Graph error explanations
 * and inbound message parsing. Used by the messaging service, the webhook and the settings page.
 */

/** Indian-first E.164 without "+": 98765 43210 / 09876543210 / +91 98765-43210 → 919876543210. Other countries need their code. */
export function toE164(p: string | null | undefined): string | null {
  let d = (p ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2); // international prefix
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1); // trunk 0 before an Indian mobile
  if (d.length === 10) return /^[6-9]/.test(d) ? `91${d}` : null; // Indian mobiles start with 6-9
  if (d.length >= 11 && d.length <= 15 && !d.startsWith("0")) return d;
  return null;
}

export type WaMode = "test" | "production";
export type WaSettings = { mode: WaMode; test_recipients: string[]; waba_id: string | null; production_approved_at: Date | null };
export const DEFAULT_WA_SETTINGS: WaSettings = { mode: "test", test_recipients: [], waba_id: null, production_approved_at: null };

/** Production needs both the owner's switch in the app and WHATSAPP_ALLOW_PRODUCTION=1 on the server. */
export const productionUnlocked = (env: Record<string, string | undefined> = process.env) => env.WHATSAPP_ALLOW_PRODUCTION === "1";
export const effectiveMode = (s: Pick<WaSettings, "mode">, env?: Record<string, string | undefined>): WaMode =>
  s.mode === "production" && productionUnlocked(env) ? "production" : "test";

export const PRODUCTION_PHRASE = "ENABLE PRODUCTION";
export const TEST_MODE_AUTOMATION = "Test mode: automated WhatsApp messages stay off until production is approved";
export const TEST_MODE_RECIPIENT = "Test mode: only allow-listed test numbers can receive messages (Integrations → WhatsApp)";

/** Null = allowed. In test mode automations never send and people may only message allow-listed numbers. */
export function modeBlock(s: Pick<WaSettings, "mode" | "test_recipients">, to: string | null, triggeredBy: "user" | "automation", env?: Record<string, string | undefined>): string | null {
  if (effectiveMode(s, env) === "production") return null;
  if (triggeredBy === "automation") return TEST_MODE_AUTOMATION;
  if (!to || !s.test_recipients.includes(to)) return TEST_MODE_RECIPIENT;
  return null;
}

/** Parses the allow-list textarea: one number per line or comma separated; returns normalised numbers or the first bad entry. */
export function parseRecipients(raw: string): { ok: true; numbers: string[] } | { ok: false; error: string } {
  const parts = raw.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 5) return { ok: false, error: "Meta's test number allows at most 5 recipients" };
  const out: string[] = [];
  for (const p of parts) {
    const n = toE164(p);
    if (!n) return { ok: false, error: `Not a valid phone number: ${p.slice(0, 20)}` };
    if (!out.includes(n)) out.push(n);
  }
  return { ok: true, numbers: out };
}

/** Plain-language meaning of common WhatsApp Cloud API error codes (shown to staff next to the raw code). */
const ERRORS: Record<number, string> = {
  0: "Authentication failed: check WHATSAPP_TOKEN",
  190: "Access token expired or invalid: temporary tokens last 24 hours, so use a System User token",
  10: "Permission missing: the token needs whatsapp_business_messaging and whatsapp_business_management",
  200: "Permission missing for this phone number or WhatsApp account",
  100: "Invalid parameter (wrong Phone Number ID, template name or language?)",
  4: "Too many API calls: wait and retry",
  80007: "WhatsApp account rate limit reached: wait and retry",
  130429: "Throughput limit reached: wait and retry",
  131026: "Message undeliverable: the number may not use WhatsApp or hasn't accepted the latest terms",
  131030: "Recipient not in the test number's allowed list: add it in Meta → WhatsApp → API Setup",
  131031: "WhatsApp account locked: check WhatsApp Manager",
  131047: "More than 24 hours since the customer last wrote: send an approved template instead",
  131051: "Unsupported message type",
  131056: "Too many messages to the same number in a short time",
  132000: "Template parameters don't match the template",
  132001: "Template doesn't exist in this language or isn't approved yet",
  132015: "Template paused because of low quality",
  133010: "Phone number not registered with the Cloud API",
  368: "Account temporarily blocked for policy violations",
};
export function explainGraphError(code: number | undefined | null): string | null {
  return code == null ? null : ERRORS[code] ?? null;
}

type InboundMsg = { type?: string; text?: { body?: string }; button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { id?: string; caption?: string }; video?: { id?: string; caption?: string }; document?: { id?: string; caption?: string; filename?: string };
  audio?: { id?: string }; sticker?: { id?: string }; location?: { name?: string; address?: string; latitude?: number; longitude?: number };
  reaction?: { emoji?: string } };

const MEDIA = ["image", "video", "document", "audio", "sticker"] as const;

/** Text to show for an inbound message, plus Meta's media id when it carries a file (not downloaded). */
export function parseInbound(m: InboundMsg): { text: string; kind: "text" | "media" | "other"; mediaType: string | null; mediaId: string | null } {
  const t = m.type ?? "unknown";
  if (t === "text") return { text: m.text?.body ?? "", kind: "text", mediaType: null, mediaId: null };
  if (t === "button") return { text: m.button?.text ?? "[button]", kind: "text", mediaType: null, mediaId: null };
  if (t === "interactive") return { text: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "[interactive reply]", kind: "text", mediaType: null, mediaId: null };
  if ((MEDIA as readonly string[]).includes(t)) {
    const media = (m as Record<string, { id?: string; caption?: string; filename?: string } | undefined>)[t];
    const label = media?.caption || media?.filename || "";
    return { text: `[${t}]${label ? ` ${label}` : ""}`, kind: "media", mediaType: t, mediaId: media?.id?.slice(0, 100) ?? null };
  }
  if (t === "location") {
    const l = m.location;
    return { text: `[location] ${l?.name ?? ""} ${l?.address ?? ""} ${l?.latitude ?? ""},${l?.longitude ?? ""}`.replace(/\s+/g, " ").trim(), kind: "other", mediaType: null, mediaId: null };
  }
  if (t === "reaction") return { text: `[reaction ${m.reaction?.emoji ?? ""}]`.trim(), kind: "other", mediaType: null, mediaId: null };
  return { text: `[${t}]`, kind: "other", mediaType: null, mediaId: null };
}

/** STOP-type keywords (English + common Hinglish) opt the contact out; START opts back in. */
export function optKeyword(text: string): "out" | "in" | null {
  const k = text.trim().toUpperCase().replace(/[.!]+$/, "");
  if (["STOP", "UNSUBSCRIBE", "STOP ALL", "OPT OUT", "OPTOUT", "BAND KARO", "BAND KAREIN", "MAT BHEJO"].includes(k)) return "out";
  if (["START", "SUBSCRIBE", "OPT IN"].includes(k)) return "in";
  return null;
}
