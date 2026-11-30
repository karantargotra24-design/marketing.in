import "server-only";
import { hasEnv } from "@/lib/env";
import { outboundSecret } from "./webhookSigning";
import { runProviderTest, type TestResult } from "./providerTests";

/** Derived from server env only. "incomplete" = some but not all required variables are set. */
export type IntegrationStatus = "built_in" | "connected" | "configured" | "incomplete" | "not_configured" | "planned";
export type Integration = {
  id: string; name: string; category: string; description: string; envVars: string[];
  status: IntegrationStatus; usedBy: string; setup: string; docs?: string; testable: boolean; webhook?: string;
  /** Step-by-step setup shown in the Integration Center. {APP_URL} is replaced with the server's public URL. */
  steps?: string[];
};

/**
 * Status is derived from server environment only: "configured" means the secrets are present,
 * "connected" means a live test passed (stored in agency.integrations). Nothing is shown as
 * connected unless that test ran and succeeded.
 */
export function integrationCatalog(): Integration[] {
  const env = (...v: string[]) => (hasEnv(...v) ? "configured" : v.some((n) => hasEnv(n)) ? "incomplete" : "not_configured") as IntegrationStatus;
  return [
    { id: "lead_webhook", steps: ["Open Clients → the client → Settings and copy its webhook URL.", "POST JSON (name, phone, email, source, utm_campaign …) to it from your form, Zapier, Make or landing page.", "Each client has its own secret URL; regenerate it there if it leaks."], name: "Inbound lead webhook", category: "Lead capture", status: "built_in", envVars: [], testable: false,
      description: "Per-client HTTPS endpoint. Website forms, Zapier/Make, landing pages and marketplaces can POST leads straight into the CRM.",
      usedBy: "CRM, Automation Studio", setup: "Copy the client's webhook URL from Clients → client → Settings." },
    { id: "csv", steps: ["Leads → Import CSV for leads; Marketing → Import report CSV for Meta/Google Ads exports.", "Leads → Export downloads a formula-safe CSV."], name: "CSV import / export", category: "Data", status: "built_in", envVars: [], testable: false,
      description: "Import leads and Meta/Google Ads Manager exports; export leads to CSV (formula-safe).", usedBy: "CRM, Marketing", setup: "No setup." },
    { id: "outbound_webhook", steps: ["Generate a random secret of at least 32 characters (e.g. your password manager's generator, letters and digits) and keep a copy in your password manager.", "hPanel → Websites → this site → Node.js → Environment variables: add OUTBOUND_WEBHOOK_SECRET, save (the app restarts).", "Press 'Send test webhook' with the URL empty: the built-in receiver verifies the signature, and the card turns Connected only if it matches.", "In Automation Studio, add a 'Send webhook' action. Receivers must verify X-ScapeOS-Signature (see docs/INTEGRATION_SETUP_GUIDE.md) and reject unsigned or stale requests."], name: "Outbound webhooks", category: "Automation",
      status: outboundSecret() ? "configured" : hasEnv("OUTBOUND_WEBHOOK_SECRET") ? "incomplete" : "not_configured", envVars: ["OUTBOUND_WEBHOOK_SECRET (32+ characters)"], testable: false,
      description: "Automation action that POSTs lead data to any HTTPS URL (Google Sheets via Apps Script, Zapier, Make, your own server). Always signed (HMAC-SHA256 with timestamp); never sent unsigned.",
      usedBy: "Automation Studio", setup: "Set OUTBOUND_WEBHOOK_SECRET, then send a test. Receivers verify X-ScapeOS-Timestamp + X-ScapeOS-Signature.", webhook: "/api/webhooks/outbound-verify" },
    { id: "anthropic", steps: ["console.anthropic.com → Settings → API keys → Create key (name it for this server).", "Settings → Limits: set a monthly spend limit.", "hPanel → Websites → this site → Node.js → Environment variables: add ANTHROPIC_API_KEY, save (the app restarts).", "Come back here and press Test connection."], name: "Anthropic Claude", category: "AI models", status: env("ANTHROPIC_API_KEY"), envVars: ["ANTHROPIC_API_KEY"], testable: true,
      description: "Powers the AI Intelligence Center agents and the AI lead-qualification automation step.", usedBy: "AI Center, Automation Studio",
      setup: "Create a key at console.anthropic.com → API keys, then set ANTHROPIC_API_KEY on the server.", docs: "https://docs.claude.com" },
    { id: "whatsapp", steps: ["Meta Business Suite: verify the business; WhatsApp Manager → add a phone number not used in the WhatsApp app.", "developers.facebook.com → create a Business app → add the WhatsApp product.", "Business settings → System users → add an admin system user → assign the app and the WhatsApp account → generate a never-expiring token with whatsapp_business_messaging + whatsapp_business_management → WHATSAPP_TOKEN.", "WhatsApp → API setup: copy the Phone number ID → WHATSAPP_PHONE_NUMBER_ID. App settings → Basic: App secret → META_APP_SECRET. Pick a long random WHATSAPP_VERIFY_TOKEN.", "WhatsApp → Configuration → Webhook: callback {APP_URL}/api/webhooks/whatsapp, verify token = WHATSAPP_VERIFY_TOKEN, subscribe to 'messages'.", "Set WHATSAPP_INBOUND_CLIENT_ID to the client workspace that receives new contacts; get your message templates approved."], name: "WhatsApp Business (Cloud API)", category: "Messaging", status: env("WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"), testable: true,
      envVars: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "META_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_INBOUND_CLIENT_ID"], webhook: "/api/webhooks/whatsapp",
      description: "Template + session messages from leads and automations, inbound messages create/attach leads, delivery statuses (sent/delivered/read/failed). Enforces opt-in, STOP opt-out and the 24-hour window.",
      usedBy: "Leads, Automation Studio", setup: "Meta Business verification, WhatsApp number, system-user token, approved templates; subscribe the webhook to 'messages'.", docs: "https://developers.facebook.com/docs/whatsapp/cloud-api" },
    { id: "email", steps: ["resend.com → Domains → Add domain (a subdomain such as mail.scapemedia.in is recommended) and add its SPF/DKIM DNS records; wait for Verified.", "API keys → Create key with 'Sending access', limited to that domain → RESEND_API_KEY.", "EMAIL_FROM = \"ScapeMedia <hello@mail.scapemedia.in>\" (must use the verified domain).", "Webhooks → Add endpoint {APP_URL}/api/webhooks/resend with email.delivered, email.bounced, email.complained → signing secret → RESEND_WEBHOOK_SECRET."], name: "Email (Resend)", category: "Messaging", status: env("RESEND_API_KEY", "EMAIL_FROM"), envVars: ["RESEND_API_KEY", "EMAIL_FROM", "RESEND_WEBHOOK_SECRET"], testable: true, webhook: "/api/webhooks/resend",
      description: "Emails from leads and automations with one-click unsubscribe; delivery, bounce and complaint events update the log and opt the contact out.", usedBy: "Leads, Automation Studio",
      setup: "Verify your sending domain (SPF/DKIM) in Resend, create an API key and a webhook for email.* events.", docs: "https://resend.com/docs" },
    { id: "meta_ads", steps: ["business.facebook.com → Settings → Users → System users → Add (admin).", "Assign assets → each client ad account with 'View performance' (ads_read). Client-owned accounts must be shared to your Business first (partner access).", "Generate token for your app with ads_read, expiry 'Never' → META_ACCESS_TOKEN.", "Map each client's act_ ID in Clients → client → Settings, then Test connection."], name: "Meta Ads (Marketing API v26)", category: "Advertising", status: env("META_ACCESS_TOKEN"), envVars: ["META_ACCESS_TOKEN", "META_GRAPH_BASE (optional)"], testable: true,
      description: "Daily sync of campaign, ad-set and ad insights (spend, impressions, clicks, leads, purchases value) per client ad account. CSV import remains the fallback.", usedBy: "Marketing Command Center, Reports",
      setup: "Business Manager system user with ads_read on each client ad account; map act_ IDs in each client's settings.", docs: "https://developers.facebook.com/docs/marketing-api/insights" },
    { id: "google_ads", steps: ["Manager (MCC) account → Admin → API Center: copy the developer token and apply for Basic access → GOOGLE_ADS_DEVELOPER_TOKEN.", "Google Cloud console → enable Google Ads API → OAuth consent screen (publish it to Production, or refresh tokens expire after 7 days) → create an OAuth client → GOOGLE_ADS_CLIENT_ID / GOOGLE_ADS_CLIENT_SECRET.", "Generate a refresh token with scope https://www.googleapis.com/auth/adwords for a Google user who can access the MCC → GOOGLE_ADS_REFRESH_TOKEN.", "GOOGLE_ADS_LOGIN_CUSTOMER_ID = MCC ID (digits only). Map customer IDs per client."], name: "Google Ads API v26", category: "Advertising", status: env("GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"),
      envVars: ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN", "GOOGLE_ADS_LOGIN_CUSTOMER_ID"], testable: true,
      description: "Daily sync of campaign, ad-group and ad metrics via searchStream (cost, impressions, clicks, conversions, value).", usedBy: "Marketing Command Center, Reports",
      setup: "Developer token from your MCC (Basic access approval), OAuth client + refresh token with the adwords scope; map customer IDs per client.", docs: "https://developers.google.com/google-ads/api" },
    { id: "razorpay", steps: ["dashboard.razorpay.com → switch to Test mode → Account & Settings → API keys → Generate → RAZORPAY_KEY_ID (rzp_test_…) and RAZORPAY_KEY_SECRET.", "Webhooks → Add: URL {APP_URL}/api/webhooks/razorpay, a strong secret → RAZORPAY_WEBHOOK_SECRET, events subscription.*, payment_link.*, payment.failed.", "Live keys only after KYC and your sign-off."], name: "Razorpay", category: "Payments", status: env("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"), envVars: ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"], testable: true, webhook: "/api/webhooks/razorpay",
      description: "Retainer plans and subscriptions, payment-link invoices, idempotent webhooks, optional portal access gating by subscription.", usedBy: "Billing, Client portal",
      setup: "Start with rzp_test_ keys; add the webhook with subscription.* and payment_link.* events.", docs: "https://razorpay.com/docs/api" },
    { id: "voice", steps: ["elevenlabs.io → Agents → create the agent and its prompt.", "Agents → Phone numbers → import your Twilio number or SIP trunk → assign the agent → copy the phone number ID → ELEVENLABS_PHONE_NUMBER_ID.", "Profile → API keys → create a key with ElevenAgents access → ELEVENLABS_API_KEY.", "Agent settings → Post-call webhook {APP_URL}/api/webhooks/voice → HMAC secret → ELEVENLABS_WEBHOOK_SECRET.", "Before real calls: legal review of TRAI/DLT rules and caller consent."], name: "Voice AI (ElevenLabs Agents)", category: "Voice", status: env("ELEVENLABS_API_KEY", "ELEVENLABS_PHONE_NUMBER_ID"), envVars: ["ELEVENLABS_API_KEY", "ELEVENLABS_PHONE_NUMBER_ID", "ELEVENLABS_WEBHOOK_SECRET", "VOICE_CALL_HOURS"], testable: true, webhook: "/api/webhooks/voice",
      description: "Outbound AI calls with consent + calling-hour checks; post-call webhook stores transcript and summary and creates a human hand-off task.", usedBy: "Leads, Voice agents",
      setup: "ElevenLabs agent + imported Twilio/SIP number (Indian numbers need DLT registration via your telecom provider); set post-call webhook. Legal review of TRAI rules before launch." },
    { id: "ga4", steps: ["Not built yet. Planned: a service account with Viewer access to each GA4 property feeds website traffic into client reports."], name: "Google Analytics 4", category: "Analytics", status: "planned", envVars: ["GA4_PROPERTY_ID", "GOOGLE_SERVICE_ACCOUNT_JSON"], testable: false,
      description: "Planned: website traffic in client reports.", usedBy: "Reports", setup: "Service account with Viewer access to the GA4 property." },
  ];
}

/** Runs a real, read-only API call to verify credentials (see providerTests.ts). */
export async function testIntegration(id: string): Promise<TestResult> {
  return runProviderTest(id);
}
