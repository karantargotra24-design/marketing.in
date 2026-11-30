import "server-only";
import { hasEnv } from "@/lib/env";
import { testAnthropic } from "./anthropic";

/** Derived from server env only. "incomplete" = some but not all required variables are set. */
export type IntegrationStatus = "built_in" | "connected" | "configured" | "incomplete" | "not_configured" | "planned";
export type Integration = {
  id: string; name: string; category: string; description: string; envVars: string[];
  status: IntegrationStatus; usedBy: string; setup: string; docs?: string; testable: boolean; webhook?: string;
};

/**
 * Status is derived from server environment only: "configured" means the secrets are present,
 * "connected" means a live test passed (stored in agency.integrations). Nothing is shown as
 * connected unless that test ran and succeeded.
 */
export function integrationCatalog(): Integration[] {
  const env = (...v: string[]) => (hasEnv(...v) ? "configured" : v.some((n) => hasEnv(n)) ? "incomplete" : "not_configured") as IntegrationStatus;
  return [
    { id: "lead_webhook", name: "Inbound lead webhook", category: "Lead capture", status: "built_in", envVars: [], testable: false,
      description: "Per-client HTTPS endpoint. Website forms, Zapier/Make, landing pages and marketplaces can POST leads straight into the CRM.",
      usedBy: "CRM, Automation Studio", setup: "Copy the client's webhook URL from Clients → client → Settings." },
    { id: "csv", name: "CSV import / export", category: "Data", status: "built_in", envVars: [], testable: false,
      description: "Import leads and Meta/Google Ads Manager exports; export leads to CSV (formula-safe).", usedBy: "CRM, Marketing", setup: "No setup." },
    { id: "outbound_webhook", name: "Outbound webhooks", category: "Automation", status: "built_in", envVars: ["OUTBOUND_WEBHOOK_SECRET (optional, signs requests)"], testable: false,
      description: "Automation action that POSTs lead data to any HTTPS URL (Google Sheets via Apps Script, Zapier, Make, your own server).",
      usedBy: "Automation Studio", setup: "Add a 'Send webhook' action. Set OUTBOUND_WEBHOOK_SECRET to sign payloads." },
    { id: "anthropic", name: "Anthropic Claude", category: "AI models", status: env("ANTHROPIC_API_KEY"), envVars: ["ANTHROPIC_API_KEY"], testable: true,
      description: "Powers the AI Intelligence Center agents and the AI lead-qualification automation step.", usedBy: "AI Center, Automation Studio",
      setup: "Create a key at console.anthropic.com → API keys, then set ANTHROPIC_API_KEY on the server.", docs: "https://docs.claude.com" },
    { id: "whatsapp", name: "WhatsApp Business (Cloud API)", category: "Messaging", status: env("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"), testable: true,
      envVars: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "META_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_INBOUND_CLIENT_ID"], webhook: "/api/webhooks/whatsapp",
      description: "Template + session messages from leads and automations, inbound messages create/attach leads, delivery statuses (sent/delivered/read/failed). Enforces opt-in, STOP opt-out and the 24-hour window.",
      usedBy: "Leads, Automation Studio", setup: "Meta Business verification, WhatsApp number, system-user token, approved templates; subscribe the webhook to 'messages'.", docs: "https://developers.facebook.com/docs/whatsapp/cloud-api" },
    { id: "email", name: "Email (Resend)", category: "Messaging", status: env("RESEND_API_KEY", "EMAIL_FROM"), envVars: ["RESEND_API_KEY", "EMAIL_FROM", "RESEND_WEBHOOK_SECRET"], testable: true, webhook: "/api/webhooks/resend",
      description: "Emails from leads and automations with one-click unsubscribe; delivery, bounce and complaint events update the log and opt the contact out.", usedBy: "Leads, Automation Studio",
      setup: "Verify your sending domain (SPF/DKIM) in Resend, create an API key and a webhook for email.* events.", docs: "https://resend.com/docs" },
    { id: "meta_ads", name: "Meta Ads (Marketing API v26)", category: "Advertising", status: env("META_ACCESS_TOKEN"), envVars: ["META_ACCESS_TOKEN", "META_GRAPH_BASE (optional)"], testable: true,
      description: "Daily sync of campaign, ad-set and ad insights (spend, impressions, clicks, leads, purchases value) per client ad account. CSV import remains the fallback.", usedBy: "Marketing Command Center, Reports",
      setup: "Business Manager system user with ads_read on each client ad account; map act_ IDs in each client's settings.", docs: "https://developers.facebook.com/docs/marketing-api/insights" },
    { id: "google_ads", name: "Google Ads API v26", category: "Advertising", status: env("GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"),
      envVars: ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN", "GOOGLE_ADS_LOGIN_CUSTOMER_ID"], testable: true,
      description: "Daily sync of campaign, ad-group and ad metrics via searchStream (cost, impressions, clicks, conversions, value).", usedBy: "Marketing Command Center, Reports",
      setup: "Developer token from your MCC (Basic access approval), OAuth client + refresh token with the adwords scope; map customer IDs per client.", docs: "https://developers.google.com/google-ads/api" },
    { id: "razorpay", name: "Razorpay", category: "Payments", status: env("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"), envVars: ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"], testable: true, webhook: "/api/webhooks/razorpay",
      description: "Retainer plans and subscriptions, payment-link invoices, idempotent webhooks, optional portal access gating by subscription.", usedBy: "Billing, Client portal",
      setup: "Start with rzp_test_ keys; add the webhook with subscription.* and payment_link.* events.", docs: "https://razorpay.com/docs/api" },
    { id: "voice", name: "Voice AI (ElevenLabs Agents)", category: "Voice", status: env("ELEVENLABS_API_KEY", "ELEVENLABS_PHONE_NUMBER_ID"), envVars: ["ELEVENLABS_API_KEY", "ELEVENLABS_PHONE_NUMBER_ID", "ELEVENLABS_WEBHOOK_SECRET", "VOICE_CALL_HOURS"], testable: true, webhook: "/api/webhooks/voice",
      description: "Outbound AI calls with consent + calling-hour checks; post-call webhook stores transcript and summary and creates a human hand-off task.", usedBy: "Leads, Voice agents",
      setup: "ElevenLabs agent + imported Twilio/SIP number (Indian numbers need DLT registration via your telecom provider); set post-call webhook. Legal review of TRAI rules before launch." },
    { id: "ga4", name: "Google Analytics 4", category: "Analytics", status: "planned", envVars: ["GA4_PROPERTY_ID", "GOOGLE_SERVICE_ACCOUNT_JSON"], testable: false,
      description: "Planned: website traffic in client reports.", usedBy: "Reports", setup: "Service account with Viewer access to the GA4 property." },
  ];
}

/** Runs a real, read-only API call to verify credentials. */
export async function testIntegration(id: string): Promise<{ ok: boolean; detail: string }> {
  const t = (ms: number) => AbortSignal.timeout(ms);
  try {
    switch (id) {
      case "anthropic": return testAnthropic();
      case "whatsapp": {
        if (!hasEnv("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID")) return { ok: false, detail: "Not configured" };
        const r = await fetch(`${process.env.META_GRAPH_BASE || "https://graph.facebook.com/v26.0"}/${process.env.WHATSAPP_PHONE_NUMBER_ID}?fields=display_phone_number,verified_name`,
          { headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, signal: t(8000) });
        return { ok: r.ok, detail: r.ok ? "Phone number reachable" : `HTTP ${r.status}` };
      }
      case "email": {
        if (!hasEnv("RESEND_API_KEY")) return { ok: false, detail: "Not configured" };
        const r = await fetch("https://api.resend.com/domains", { headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: t(8000) });
        return { ok: r.ok, detail: r.ok ? "Resend key valid" : `HTTP ${r.status}` };
      }
      case "google_ads": {
        if (!hasEnv("GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN")) return { ok: false, detail: "Not configured" };
        const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: t(8000), headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ grant_type: "refresh_token", client_id: process.env.GOOGLE_ADS_CLIENT_ID!, client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET!, refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN! }) });
        return { ok: r.ok, detail: r.ok ? "OAuth refresh token valid" : `HTTP ${r.status}` };
      }
      case "voice": {
        if (!hasEnv("ELEVENLABS_API_KEY")) return { ok: false, detail: "Not configured" };
        const r = await fetch("https://api.elevenlabs.io/v1/user", { headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, signal: t(8000) });
        return { ok: r.ok, detail: r.ok ? "API key valid" : `HTTP ${r.status}` };
      }
      case "meta_ads": {
        if (!hasEnv("META_ACCESS_TOKEN")) return { ok: false, detail: "Not configured" };
        const r = await fetch(`${process.env.META_GRAPH_BASE || "https://graph.facebook.com/v26.0"}/me?fields=id,name`, { headers: { authorization: `Bearer ${process.env.META_ACCESS_TOKEN}` }, signal: t(8000) });
        return { ok: r.ok, detail: r.ok ? "Token valid" : `HTTP ${r.status}` };
      }
      case "razorpay": {
        if (!hasEnv("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET")) return { ok: false, detail: "Not configured" };
        const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
        const r = await fetch("https://api.razorpay.com/v1/payments?count=1", { headers: { authorization: `Basic ${auth}` }, signal: t(8000) });
        return { ok: r.ok, detail: r.ok ? "Keys valid" : `HTTP ${r.status}` };
      }
      default: return { ok: false, detail: "No live test for this integration" };
    }
  } catch {
    return { ok: false, detail: "Network error or timeout" };
  }
}
