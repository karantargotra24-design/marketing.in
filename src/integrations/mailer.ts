import "server-only";
import crypto from "node:crypto";
import nodemailer from "nodemailer";

/**
 * Outgoing email. SMTP (your own mailbox, e.g. Hostinger Email) is used when SMTP_USER + SMTP_PASSWORD are set;
 * otherwise Resend (RESEND_API_KEY). EMAIL_FROM is required either way, e.g. "ScapeMedia <hello@scapemedia.in>".
 */
type Env = Record<string, string | undefined>;
export const HOSTINGER_SMTP = { host: "smtp.hostinger.com", port: 465 };

export const smtpConfigured = (env: Env = process.env) => Boolean(env.SMTP_USER?.trim() && env.SMTP_PASSWORD?.trim() && env.EMAIL_FROM?.trim());
export const resendConfigured = (env: Env = process.env) => Boolean(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim());
export const emailProvider = (env: Env = process.env): "smtp" | "resend" | null => (smtpConfigured(env) ? "smtp" : resendConfigured(env) ? "resend" : null);
export const emailConfigured = (env: Env = process.env) => emailProvider(env) !== null;
export const EMAIL_SETUP_HINT = "Email not connected: set SMTP_USER, SMTP_PASSWORD and EMAIL_FROM (your Hostinger mailbox) on the server.";

export function smtpOptions(env: Env = process.env) {
  const port = Number(env.SMTP_PORT?.trim() || HOSTINGER_SMTP.port);
  return {
    host: env.SMTP_HOST?.trim() || HOSTINGER_SMTP.host, port,
    secure: port === 465, // 465 = implicit TLS; 587 = STARTTLS (required below)
    requireTLS: port !== 465,
    auth: { user: env.SMTP_USER!.trim(), pass: env.SMTP_PASSWORD!.trim() },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  };
}

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
let transportKey = "";
function getTransport() {
  const o = smtpOptions();
  const key = `${o.host}:${o.port}:${o.auth.user}:${crypto.createHash("sha256").update(o.auth.pass).digest("hex")}`;
  if (!transport || key !== transportKey) { transport = nodemailer.createTransport(o); transportKey = key; }
  return transport;
}

export type MailResult = { ok: true; id: string; provider: "smtp" | "resend" } | { ok: false; error: string; provider: "smtp" | "resend" | null };

/** Plain-text email. Never throws. Errors never include credentials. */
export async function sendMail(m: { to: string; subject: string; text: string; headers?: Record<string, string> }): Promise<MailResult> {
  const provider = emailProvider();
  if (!provider) return { ok: false, error: EMAIL_SETUP_HINT, provider: null };
  if (provider === "smtp") {
    try {
      const info = await getTransport().sendMail({ from: process.env.EMAIL_FROM!.trim(), to: m.to, subject: m.subject, text: m.text, headers: m.headers });
      if (info.rejected?.length) return { ok: false, error: `SMTP rejected ${info.rejected.length} recipient(s)`, provider };
      return { ok: true, id: info.messageId || crypto.randomUUID(), provider };
    } catch (e) {
      return { ok: false, error: smtpError(e), provider };
    }
  }
  try {
    const res = await fetch(`${process.env.RESEND_API_BASE || "https://api.resend.com"}/emails`, { method: "POST", signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [m.to], subject: m.subject, text: m.text, headers: m.headers }) });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok || !json.id) return { ok: false, error: `Resend ${res.status}: ${json.message ?? "error"}`, provider };
    return { ok: true, id: json.id, provider };
  } catch {
    return { ok: false, error: "Could not reach Resend", provider };
  }
}

/** Plain-language SMTP failure (nodemailer error codes / SMTP reply codes). */
export function smtpError(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; response?: string };
  if (err?.code === "EAUTH" || err?.responseCode === 535) return "SMTP login failed: check SMTP_USER (full email address) and SMTP_PASSWORD (the mailbox password)";
  if (err?.code === "ETIMEDOUT" || err?.code === "ECONNECTION" || err?.code === "ESOCKET" || err?.code === "EDNS") return "Could not connect to the SMTP server (host/port or network)";
  if (err?.responseCode === 550 || err?.responseCode === 553) return "The SMTP server refused the sender or recipient: EMAIL_FROM must be this mailbox (or one of its aliases)";
  if (err?.responseCode === 421 || err?.responseCode === 451 || err?.responseCode === 452) return "The SMTP server is limiting sending right now (daily or hourly quota). Try later.";
  return `SMTP error${err?.responseCode ? ` ${err.responseCode}` : ""}`;
}
