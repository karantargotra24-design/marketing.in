import "server-only";
import { hasEnv } from "@/lib/env";
import { testAnthropic } from "./anthropic";

export type IntegrationStatus = "built_in" | "connected" | "configured" | "not_configured" | "planned";
export type Integration = {
  id: string; name: string; category: string; description: string; envVars: string[];
  status: IntegrationStatus; usedBy: string; setup: string; docs?: string; testable: boolean;
};

/**
 * Status is derived from server environment only: "configured" means the secrets are present,
 * "connected" means a live test passed (stored in agency.integrations). Nothing is shown as
 * connected unless that test ran and succeeded.
 */
export function integrationCatalog(): Integration[] {
  const env = (...v: string[]) => (hasEnv(...v) ? "configured" : "not_configured") as IntegrationStatus;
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
    { id: "whatsapp", name: "WhatsApp Business (Cloud API)", category: "Messaging", status: env("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"), envVars: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"], testable: true,
      description: "Sends approved WhatsApp template messages from automations.", usedBy: "Automation Studio",
      setup: "Meta Business Suite → WhatsApp Manager: verify business, add number, create a system-user token and approved templates.", docs: "https://developers.facebook.com/docs/whatsapp/cloud-api" },
    { id: "email", name: "Email (Resend)", category: "Messaging", status: env("RESEND_API_KEY", "EMAIL_FROM"), envVars: ["RESEND_API_KEY", "EMAIL_FROM"], testable: true,
      description: "Transactional email from automations.", usedBy: "Automation Studio", setup: "Verify your sending domain in Resend, then set the key and from-address.", docs: "https://resend.com/docs" },
    { id: "meta_ads", name: "Meta Ads (Marketing API)", category: "Advertising", status: env("META_ACCESS_TOKEN", "META_AD_ACCOUNT_IDS"), envVars: ["META_ACCESS_TOKEN", "META_AD_ACCOUNT_IDS"], testable: true,
      description: "Connection test available. Automatic daily metric sync is planned; today, import Ads Manager CSV exports.", usedBy: "Marketing Command Center",
      setup: "Meta developer app with ads_read, system-user token from Business Manager.", docs: "https://developers.facebook.com/docs/marketing-apis" },
    { id: "google_ads", name: "Google Ads API", category: "Advertising", status: "planned", envVars: ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"], testable: false,
      description: "Planned: needs an approved developer token and OAuth. Today, import Google Ads report CSVs.", usedBy: "Marketing Command Center",
      setup: "Apply for a developer token in a Google Ads manager account (approval takes days).", docs: "https://developers.google.com/google-ads/api" },
    { id: "razorpay", name: "Razorpay", category: "Payments", status: env("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"), envVars: ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"], testable: true,
      description: "Connection test available. Client invoicing and payment links are planned for the billing module.", usedBy: "Planned: Billing",
      setup: "Razorpay Dashboard → Account & Settings → API keys.", docs: "https://razorpay.com/docs/api" },
    { id: "voice", name: "Voice calling (telephony + voice AI)", category: "Voice", status: "planned", envVars: ["EXOTEL_* or TWILIO_*", "ELEVENLABS_API_KEY"], testable: false,
      description: "Planned: places AI voice-agent calls. Voice agent scripts and the call log already work; calls are logged manually today.",
      usedBy: "Voice Agents", setup: "Needs a DLT-registered Indian number (Exotel/Plivo/Twilio) plus a voice AI provider." },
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
        const r = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}?fields=display_phone_number,verified_name`,
          { headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, signal: t(8000) });
        return { ok: r.ok, detail: r.ok ? "Phone number reachable" : `HTTP ${r.status}` };
      }
      case "email": {
        if (!hasEnv("RESEND_API_KEY")) return { ok: false, detail: "Not configured" };
        const r = await fetch("https://api.resend.com/domains", { headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: t(8000) });
        return { ok: r.ok, detail: r.ok ? "Resend key valid" : `HTTP ${r.status}` };
      }
      case "meta_ads": {
        if (!hasEnv("META_ACCESS_TOKEN")) return { ok: false, detail: "Not configured" };
        const r = await fetch(`https://graph.facebook.com/v21.0/me?fields=id,name`, { headers: { authorization: `Bearer ${process.env.META_ACCESS_TOKEN}` }, signal: t(8000) });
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
