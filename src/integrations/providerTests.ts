import "server-only";
import crypto from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_MODEL } from "./anthropic";
import { freeAiBase, freeModelName } from "./freeAi";
import nodemailer from "nodemailer";
import { smtpError, smtpOptions } from "./mailer";
import { AI_MODELS, DEFAULT_AGENT_MODEL, DEFAULT_MODEL as DEFAULT_FREE_MODEL } from "@/lib/aiModels";
import { Ga4Error, listAccessibleProperties, readServiceAccount } from "./ga4";
import { withoutAiGateway } from "@/lib/env";

/**
 * Read-only connection tests against each provider's real API. Nothing here sends a message, places a call,
 * charges money or changes provider data. Results never contain secret values (see redactSecrets).
 */
export type TestKind = "ok" | "not_configured" | "auth" | "permission" | "not_found" | "rate_limit" | "provider" | "network" | "config";
export type TestResult = { ok: boolean; kind: TestKind; detail: string; warnings: string[] };
type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;

/** Every variable that identifies a provider's credentials (used for redaction and change detection). */
export const PROVIDER_ENV: Record<string, { required: string[]; optional: string[] }> = {
  free_ai: { required: ["FREE_AI_API_KEY"], optional: ["FREE_AI_BASE_URL", "FREE_AI_MODEL"] },
  anthropic: { required: ["ANTHROPIC_API_KEY"], optional: [] },
  whatsapp: { required: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"], optional: ["META_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_INBOUND_CLIENT_ID", "WHATSAPP_BUSINESS_ACCOUNT_ID"] },
  email: { required: ["EMAIL_FROM"], optional: ["SMTP_USER", "SMTP_PASSWORD", "SMTP_HOST", "SMTP_PORT", "RESEND_API_KEY", "RESEND_WEBHOOK_SECRET"] },
  meta_ads: { required: ["META_ACCESS_TOKEN"], optional: [] },
  google_ads: { required: ["GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_ID", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"], optional: ["GOOGLE_ADS_LOGIN_CUSTOMER_ID"] },
  razorpay: { required: ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET"], optional: ["RAZORPAY_WEBHOOK_SECRET"] },
  voice: { required: ["ELEVENLABS_API_KEY", "ELEVENLABS_PHONE_NUMBER_ID"], optional: ["ELEVENLABS_WEBHOOK_SECRET"] },
  outbound_webhook: { required: ["OUTBOUND_WEBHOOK_SECRET"], optional: [] },
  ga4: { required: ["GOOGLE_SERVICE_ACCOUNT_JSON"], optional: [] },
  meta_leads: { required: ["META_ACCESS_TOKEN", "META_APP_SECRET", "META_LEADS_VERIFY_TOKEN"], optional: [] },
};

/** Values that must never appear in a stored or displayed result. */
const SECRET_VARS = ["SMTP_PASSWORD", "FREE_AI_API_KEY", "ANTHROPIC_API_KEY", "WHATSAPP_TOKEN", "META_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "RESEND_API_KEY", "RESEND_WEBHOOK_SECRET",
  "META_ACCESS_TOKEN", "GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET",
  "ELEVENLABS_API_KEY", "ELEVENLABS_WEBHOOK_SECRET", "OUTBOUND_WEBHOOK_SECRET", "GOOGLE_SERVICE_ACCOUNT_JSON", "META_LEADS_VERIFY_TOKEN", "SESSION_SECRET", "CRON_SECRET", "HEALTH_TOKEN", "DATABASE_URL"];

export function redactSecrets(text: string, env: Env = process.env): string {
  let out = text;
  for (const n of SECRET_VARS) { const v = env[n]?.trim(); if (v && v.length >= 6) out = out.split(v).join("[redacted]"); }
  // Belt and braces: token-shaped strings from provider messages.
  out = out.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[redacted]");
  return out.replace(/\b(EAA[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9_-]{10,}|gsk_[A-Za-z0-9]{16,}|sk-or-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{30,}|re_[A-Za-z0-9_]{16,}|ya29\.[A-Za-z0-9._-]{10,}|1\/\/[A-Za-z0-9._-]{20,})/g, "[redacted]").slice(0, 600);
}

const has = (env: Env, ...names: string[]) => names.every((n) => Boolean(env[n]?.trim()));

/** Short HMAC of the credential values, so a later credential change marks the old test result stale. Not reversible. */
/** Bump a provider's version when its connection test changes meaningfully: stored results then count as stale and are re-tested on the next tick. */
const TEST_VERSION: Record<string, number> = { anthropic: 2 };
export function credentialFingerprint(id: string, env: Env = process.env): string | null {
  env = withoutAiGateway(env);
  const vars = PROVIDER_ENV[id];
  if (!vars) return null;
  const material = [...vars.required, ...vars.optional].map((n) => `${n}=${env[n]?.trim() ?? ""}`).join("\n");
  return crypto.createHmac("sha256", env.SESSION_SECRET || "fingerprint").update(`${id}\nv${TEST_VERSION[id] ?? 1}\n${material}`).digest("hex").slice(0, 16);
}

const result = (ok: boolean, kind: TestKind, detail: string, warnings: string[] = []): TestResult => ({ ok, kind, detail, warnings });

async function call(f: Fetch, url: string, init: RequestInit = {}): Promise<{ status: number; json: unknown; text: string } | { status: 0; error: "timeout" | "network" }> {
  // One retry for network errors and 5xx; 429 is reported, not hammered.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await f(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(10_000) });
      const text = await res.text().catch(() => "");
      let json: unknown = null; try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
      if (res.status >= 500 && attempt === 0) { await new Promise((r) => setTimeout(r, 1200)); continue; }
      return { status: res.status, json, text };
    } catch (e) {
      if (attempt === 0) { await new Promise((r) => setTimeout(r, 1200)); continue; }
      return { status: 0, error: e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network" };
    }
  }
  return { status: 0, error: "network" };
}

/** Generic HTTP → plain-language mapping, used when a provider has no more specific error. */
export function httpFailure(provider: string, status: number, message?: string): TestResult {
  const m = message ? `: ${message}` : "";
  if (status === 0) return result(false, "network", `Could not reach ${provider} (network error or timeout). Try again shortly.`);
  if (status === 401) return result(false, "auth", `${provider} rejected the credentials (invalid, expired or revoked)${m}`);
  if (status === 403) return result(false, "permission", `${provider} denied access: the credential is missing a required permission${m}`);
  if (status === 404) return result(false, "not_found", `${provider} could not find the configured resource${m}`);
  if (status === 429) return result(false, "rate_limit", `${provider} rate limit reached. Wait a few minutes and test again${m}`);
  if (status >= 500) return result(false, "provider", `${provider} is having problems (HTTP ${status}). Try again later${m}`);
  return result(false, "config", `${provider} returned HTTP ${status}${m}`);
}

const pick = (j: unknown, ...path: string[]): unknown => path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), j);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

// ---------- providers ----------

/** Lists the models the key can use (no tokens spent) and checks the free models the agents default to. */
async function freeAi(env: Env, f: Fetch): Promise<TestResult> {
  const base = freeAiBase(env);
  const host = (() => { try { return new URL(base).host; } catch { return ""; } })();
  if (!host || !base.startsWith("https://")) return result(false, "config", "FREE_AI_BASE_URL must be an https:// URL");
  const r = await call(f, `${base}/models`, { headers: { authorization: `Bearer ${env.FREE_AI_API_KEY!.trim()}` } });
  if (r.status !== 200 || !("json" in r)) return httpFailure(`Free AI (${host})`, r.status, "json" in r ? str(pick(r.json, "error", "message")) : undefined);
  const ids = new Set(((pick(r.json, "data") as { id?: string }[] | undefined) ?? []).map((m) => String(m.id ?? "").replace(/^models\//, "")));
  const wanted = [...new Set([DEFAULT_FREE_MODEL, ...Object.values(DEFAULT_AGENT_MODEL), ...AI_MODELS.filter((m) => m.provider === "free_ai").map((m) => m.id)])]
    .map((id) => freeModelName(id, env));
  const missing = [...new Set(wanted)].filter((m) => !ids.has(m));
  const defaultName = freeModelName(DEFAULT_FREE_MODEL, env);
  if (!ids.has(defaultName)) return result(false, "not_found", `Key works on ${host} (${ids.size} models), but the default model ${defaultName} is not available. Set FREE_AI_MODEL to one of: ${[...ids].slice(0, 8).join(", ")}`);
  return result(true, "ok", `Connected to ${host}. ${ids.size} models available, including ${defaultName}.`, missing.length ? [`Not available on this key: ${missing.join(", ")}. Agents set to these will fail; pick another model in Configure agents.`] : []);
}

async function anthropic(env: Env, f: Fetch): Promise<TestResult> {
  // Official SDK, no retries (the caller reports failures). Two free calls: model metadata for the exact model the app uses,
  // then a token count on the Messages endpoint the AI Center calls. Nothing is generated or billed.
  const model = DEFAULT_MODEL;
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY!.trim(), baseURL: env.ANTHROPIC_BASE_URL?.trim() || "https://api.anthropic.com", fetch: f, maxRetries: 0, timeout: 10_000 });
  try {
    const info = await client.models.retrieve(model);
    const count = await client.messages.countTokens({ model, messages: [{ role: "user", content: "Connection check" }] });
    return result(true, "ok", `API key valid · ${info.display_name ?? model} (${info.id}) available to the AI Center · Messages API reachable (token count ${count.input_tokens}). No tokens billed.`);
  } catch (e) {
    if (e instanceof Anthropic.NotFoundError) return result(false, "not_found", `API key valid, but model ${model} is not available to this key/organization.`);
    if (e instanceof Anthropic.APIError && e.status === 529) return result(false, "provider", "Anthropic is overloaded right now. Try again in a few minutes.");
    if (e instanceof Anthropic.APIError && e.status === 400 && /credit balance/i.test(e.message))
      return result(false, "config", `API key valid and ${model} available, but the Anthropic account has no credits, so AI replies and AI lead qualification will fail. Add credits in console.anthropic.com → Settings → Billing, then test again.`);
    if (e instanceof Anthropic.APIError && e.status) return httpFailure("Anthropic", e.status, str(pick(e.error, "error", "message")));
    return httpFailure("Anthropic", 0);
  }
}

const META_RATE = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);
function metaFailure(provider: string, r: { status: number; json?: unknown }): TestResult {
  const code = Number(pick(r.json, "error", "code")); const sub = Number(pick(r.json, "error", "error_subcode"));
  const msg = str(pick(r.json, "error", "message"));
  if (code === 190) return result(false, "auth", `${provider} token is ${sub === 463 ? "expired" : "invalid or revoked"} (Meta error 190${sub ? `/${sub}` : ""}). Generate a new system-user token.`);
  if (code === 10 || (code >= 200 && code <= 299)) return result(false, "permission", `${provider} token is missing a permission (Meta error ${code})${msg ? `: ${msg}` : ""}`);
  if (META_RATE.has(code)) return result(false, "rate_limit", `${provider} rate limit reached (Meta error ${code}). Wait and test again.`);
  if (code === 100 && r.status === 400) return result(false, "not_found", `${provider}: the configured ID was not found or is not accessible (Meta error 100)${msg ? `: ${msg}` : ""}`);
  return httpFailure(provider, r.status, msg);
}

async function whatsapp(env: Env, f: Fetch): Promise<TestResult> {
  const base = env.META_GRAPH_BASE?.trim() || "https://graph.facebook.com/v26.0";
  const r = await call(f, `${base}/${encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID!.trim())}?fields=display_phone_number,verified_name,quality_rating`,
    { headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN!.trim()}` } });
  if (r.status !== 200 || !("json" in r)) return r.status === 0 ? httpFailure("WhatsApp", 0) : metaFailure("WhatsApp", r);
  const warnings: string[] = [];
  if (!has(env, "META_APP_SECRET", "WHATSAPP_VERIFY_TOKEN")) warnings.push("Inbound messages and delivery statuses need META_APP_SECRET and WHATSAPP_VERIFY_TOKEN");
  if (!has(env, "WHATSAPP_INBOUND_CLIENT_ID")) warnings.push("Set WHATSAPP_INBOUND_CLIENT_ID so new WhatsApp contacts become leads");
  return result(true, "ok", `Number ${str(pick(r.json, "display_phone_number")) ?? "?"} (${str(pick(r.json, "verified_name")) ?? "name pending"}), quality ${str(pick(r.json, "quality_rating")) ?? "unknown"}`, warnings);
}

/** SMTP login check: connects, upgrades to TLS and authenticates. Sends nothing. Replaceable in tests. */
export type SmtpVerify = (opts: ReturnType<typeof smtpOptions>) => Promise<unknown>;
const realSmtpVerify: SmtpVerify = async (opts) => { const t = nodemailer.createTransport(opts); try { return await t.verify(); } finally { t.close(); } };

async function smtp(env: Env, verify: SmtpVerify): Promise<TestResult> {
  const from = /<?([^<>\s]+@[^<>\s]+)>?\s*$/.exec(env.EMAIL_FROM ?? "")?.[1]?.toLowerCase();
  if (!from) return result(false, "config", 'EMAIL_FROM must look like "ScapeMedia <hello@yourdomain.in>"');
  const opts = smtpOptions(env);
  const warnings = ["Bounce/complaint tracking isn't available over SMTP; bounces arrive in the mailbox inbox"];
  if (opts.auth.user.toLowerCase() !== from) warnings.unshift(`EMAIL_FROM (${from}) differs from SMTP_USER (${opts.auth.user}); Hostinger only sends as the mailbox itself or its aliases`);
  try {
    await verify(opts);
    return result(true, "ok", `Logged in to ${opts.host}:${opts.port} as ${opts.auth.user}. Emails will be sent from ${from}.`, warnings);
  } catch (e) {
    const msg = smtpError(e);
    return result(false, /login failed/.test(msg) ? "auth" : /connect/.test(msg) ? "network" : "config", msg, warnings);
  }
}

async function email(env: Env, f: Fetch, deps: Deps = {}): Promise<TestResult> {
  if (has(env, "SMTP_USER", "SMTP_PASSWORD")) return smtp(env, deps.smtpVerify ?? realSmtpVerify);
  if (!has(env, "RESEND_API_KEY")) return result(false, "not_configured", "Credentials required: SMTP_USER and SMTP_PASSWORD (your Hostinger mailbox), or RESEND_API_KEY");
  const base = env.RESEND_API_BASE?.trim() || "https://api.resend.com";
  const domain = /@([^>\s]+)>?\s*$/.exec(env.EMAIL_FROM ?? "")?.[1]?.toLowerCase();
  if (!domain) return result(false, "config", 'EMAIL_FROM must look like "ScapeMedia <hello@yourdomain.in>"');
  const r = await call(f, `${base}/domains`, { headers: { authorization: `Bearer ${env.RESEND_API_KEY!.trim()}` } });
  const warnings = has(env, "RESEND_WEBHOOK_SECRET") ? [] : ["Bounce/complaint tracking needs RESEND_WEBHOOK_SECRET"];
  if (r.status === 401 && "json" in r && str(pick(r.json, "name")) === "restricted_api_key")
    // A sending-only key (Resend's recommendation) is valid but cannot list domains.
    return result(true, "ok", `Sending-only API key accepted for ${domain}. Domain verification can't be read with this key type; check it in Resend → Domains.`, warnings);
  if (r.status !== 200 || !("json" in r)) return httpFailure("Resend", r.status, "json" in r ? str(pick(r.json, "message")) : undefined);
  const list = (pick(r.json, "data") as { name?: string; status?: string }[] | undefined) ?? [];
  const d = list.find((x) => x.name?.toLowerCase() === domain);
  if (!d) return result(false, "config", `Key valid, but ${domain} (from EMAIL_FROM) is not added in Resend. Add and verify it under Domains.`, warnings);
  if (d.status !== "verified") return result(false, "config", `Key valid, but ${domain} is "${d.status}" in Resend. Finish the DNS (SPF/DKIM) records until it shows Verified.`, warnings);
  return result(true, "ok", `API key valid · ${domain} verified`, warnings);
}

async function metaAds(env: Env, f: Fetch): Promise<TestResult> {
  const base = env.META_GRAPH_BASE?.trim() || "https://graph.facebook.com/v26.0";
  const auth = { authorization: `Bearer ${env.META_ACCESS_TOKEN!.trim()}` };
  const me = await call(f, `${base}/me?fields=id,name`, { headers: auth });
  if (me.status !== 200 || !("json" in me)) return me.status === 0 ? httpFailure("Meta", 0) : metaFailure("Meta", me);
  const acc = await call(f, `${base}/me/adaccounts?fields=id,account_status&limit=100`, { headers: auth });
  if (acc.status !== 200 || !("json" in acc)) return acc.status === 0 ? httpFailure("Meta", 0) : metaFailure("Meta", acc);
  const rows = (pick(acc.json, "data") as { id?: string; account_status?: number }[] | undefined) ?? [];
  const name = str(pick(me.json, "name")) ?? "token";
  if (rows.length === 0) return result(false, "permission", `Token for "${name}" is valid but no ad accounts are shared with it. Assign client ad accounts to the system user with ads_read.`);
  const active = rows.filter((a) => a.account_status === 1).length;
  return result(true, "ok", `Token valid ("${name}") · ${rows.length} ad account${rows.length === 1 ? "" : "s"} readable (${active} active)`);
}

const GADS_ERR = /"(authenticationError|authorizationError|quotaError|requestError|headerError)"\s*:\s*"([A-Z_]+)"/;
async function googleAds(env: Env, f: Fetch): Promise<TestResult> {
  const tok = await call(f, "https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: env.GOOGLE_ADS_CLIENT_ID!.trim(), client_secret: env.GOOGLE_ADS_CLIENT_SECRET!.trim(), refresh_token: env.GOOGLE_ADS_REFRESH_TOKEN!.trim() }).toString() });
  if (tok.status === 0) return httpFailure("Google", 0);
  const access = "json" in tok ? str(pick(tok.json, "access_token")) : undefined;
  if (tok.status !== 200 || !access) {
    const err = "json" in tok ? str(pick(tok.json, "error")) : undefined;
    if (err === "invalid_grant") return result(false, "auth", "Google refresh token is expired or revoked. Generate a new one with the adwords scope.");
    if (err === "invalid_client" || err === "unauthorized_client") return result(false, "auth", "Google OAuth client ID/secret is wrong or not allowed for this refresh token.");
    return httpFailure("Google OAuth", tok.status, err);
  }
  const v = env.GOOGLE_ADS_API_VERSION?.trim() || "v26";
  const headers: Record<string, string> = { authorization: `Bearer ${access}`, "developer-token": env.GOOGLE_ADS_DEVELOPER_TOKEN!.trim() };
  const login = env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/\D/g, "");
  if (login) headers["login-customer-id"] = login;
  const r = await call(f, `https://googleads.googleapis.com/${v}/customers:listAccessibleCustomers`, { headers });
  if (r.status === 200 && "json" in r) {
    const n = ((pick(r.json, "resourceNames") as string[] | undefined) ?? []).length;
    if (n === 0) return result(false, "permission", "OAuth and developer token valid, but this Google user can't access any Google Ads account.");
    return result(true, "ok", `OAuth + developer token valid · ${n} accessible Google Ads account${n === 1 ? "" : "s"}`);
  }
  const code = "text" in r ? GADS_ERR.exec(r.text)?.[2] : undefined;
  if (code === "DEVELOPER_TOKEN_NOT_APPROVED") return result(false, "permission", "Developer token is only approved for test accounts. Apply for Basic access in the MCC's API Center.");
  if (code === "DEVELOPER_TOKEN_INVALID" || code === "DEVELOPER_TOKEN_PROHIBITED") return result(false, "auth", `Google Ads developer token rejected (${code}).`);
  if (code === "USER_PERMISSION_DENIED") return result(false, "permission", "This Google user lacks access to the login customer. Check GOOGLE_ADS_LOGIN_CUSTOMER_ID.");
  if (code === "RESOURCE_EXHAUSTED" || r.status === 429) return result(false, "rate_limit", "Google Ads API quota reached. Try again later.");
  return httpFailure("Google Ads", r.status, code ?? ("json" in r ? str(pick(r.json, "error", "message")) : undefined));
}

async function razorpay(env: Env, f: Fetch): Promise<TestResult> {
  const id = env.RAZORPAY_KEY_ID!.trim();
  const mode = id.startsWith("rzp_live_") ? "LIVE" : id.startsWith("rzp_test_") ? "test" : "unknown";
  const r = await call(f, "https://api.razorpay.com/v1/payments?count=1", { headers: { authorization: `Basic ${Buffer.from(`${id}:${env.RAZORPAY_KEY_SECRET!.trim()}`).toString("base64")}` } });
  if (r.status !== 200) return httpFailure("Razorpay", r.status, "json" in r ? str(pick(r.json, "error", "description")) : undefined);
  const warnings = has(env, "RAZORPAY_WEBHOOK_SECRET") ? [] : ["Payment/subscription updates need RAZORPAY_WEBHOOK_SECRET"];
  if (mode === "LIVE") warnings.push(env.RAZORPAY_ALLOW_LIVE === "1" ? "Live keys with RAZORPAY_ALLOW_LIVE=1: real money" : "Live keys: creating plans, subscriptions and payment links is blocked until RAZORPAY_ALLOW_LIVE=1");
  return result(true, "ok", `Keys valid (${mode} mode). Read-only check, nothing charged.`, warnings);
}

async function voice(env: Env, f: Fetch): Promise<TestResult> {
  const base = env.ELEVENLABS_API_BASE?.trim() || "https://api.elevenlabs.io";
  const r = await call(f, `${base}/v1/convai/phone-numbers/${encodeURIComponent(env.ELEVENLABS_PHONE_NUMBER_ID!.trim())}`, { headers: { "xi-api-key": env.ELEVENLABS_API_KEY!.trim() } });
  const status = "json" in r ? str(pick(r.json, "detail", "status")) : undefined;
  if (r.status === 401 && status === "missing_permissions") return result(false, "permission", "ElevenLabs key lacks the Agents/phone-number read permission. Enable ElevenAgents access on the key.");
  if (r.status === 404) return result(false, "not_found", "ELEVENLABS_PHONE_NUMBER_ID was not found in this ElevenLabs workspace. Copy the ID from Agents → Phone numbers.");
  if (r.status !== 200 || !("json" in r)) return httpFailure("ElevenLabs", r.status, "json" in r ? str(pick(r.json, "detail", "message")) : undefined);
  const warnings: string[] = [];
  if (!has(env, "ELEVENLABS_WEBHOOK_SECRET")) warnings.push("Transcripts and summaries need ELEVENLABS_WEBHOOK_SECRET (post-call webhook)");
  if (!pick(r.json, "assigned_agent")) warnings.push("No agent is assigned to this number in ElevenLabs yet");
  return result(true, "ok", `API key valid · number ${str(pick(r.json, "phone_number")) ?? "?"} (${str(pick(r.json, "provider")) ?? "provider ?"}) found. No call placed.`, warnings);
}

async function ga4(env: Env, f: Fetch): Promise<TestResult> {
  const sa = readServiceAccount(env);
  if (!sa) return result(false, "config", "GOOGLE_SERVICE_ACCOUNT_JSON is not a valid service-account key (paste the JSON key file, or its base64)");
  try {
    const props = await listAccessibleProperties(env, f);
    if (props.length === 0) return result(false, "permission", `Service account ${sa.client_email} is valid but can read no GA4 property. In GA4 → Admin → Property access management, add it as Viewer.`);
    return result(true, "ok", `Service account valid · ${props.length} GA4 propert${props.length === 1 ? "y" : "ies"} readable (e.g. ${props[0].name || props[0].id}, ID ${props[0].id})`, ["Enter each client's GA4 property ID in Clients → client → Settings"]);
  } catch (e) {
    if (e instanceof Ga4Error) return result(false, e.kind, e.message);
    throw e;
  }
}

async function metaLeads(env: Env, f: Fetch): Promise<TestResult> {
  const base = env.META_GRAPH_BASE?.trim() || "https://graph.facebook.com/v26.0";
  const r = await call(f, `${base}/me/permissions`, { headers: { authorization: `Bearer ${env.META_ACCESS_TOKEN!.trim()}` } });
  if (r.status !== 200 || !("json" in r)) return r.status === 0 ? httpFailure("Meta", 0) : metaFailure("Meta", r);
  const granted = new Set(((pick(r.json, "data") as { permission?: string; status?: string }[] | undefined) ?? []).filter((p) => p.status === "granted").map((p) => p.permission));
  if (!granted.has("leads_retrieval")) return result(false, "permission", "Token is valid but lacks leads_retrieval. Regenerate the system-user token with leads_retrieval (and pages_manage_metadata, pages_show_list).");
  const warnings = granted.has("pages_manage_metadata") ? [] : ["Without pages_manage_metadata the 'Subscribe Page' button can't connect Pages; subscribe them in the Meta app instead"];
  return result(true, "ok", "Token can read leads (leads_retrieval granted); webhook signature and verify token configured. Map each client's Facebook Page ID.", warnings);
}

type Deps = { smtpVerify?: SmtpVerify };
const TESTS: Record<string, (env: Env, f: Fetch, deps?: Deps) => Promise<TestResult>> = { meta_leads: metaLeads, free_ai: freeAi, anthropic, whatsapp, email, meta_ads: metaAds, google_ads: googleAds, razorpay, voice, ga4 };

export const isTestable = (id: string) => id in TESTS;

/** Runs the provider's read-only test. Never throws; never returns secret values. */
export async function runProviderTest(id: string, env: Env = process.env, f: Fetch = fetch, deps: Deps = {}): Promise<TestResult> {
  const t = TESTS[id];
  if (!t) return result(false, "config", "No live test for this integration");
  env = withoutAiGateway(env); // Netlify AI Gateway credentials are not the owner's: never tested, never used
  const vars = PROVIDER_ENV[id];
  const missing = vars.required.filter((n) => !env[n]?.trim());
  if (missing.length) return result(false, "not_configured", `Credentials required: ${missing.join(", ")}`);
  try {
    const r = await t(env, f, deps);
    return { ...r, detail: redactSecrets(r.detail, env), warnings: r.warnings.map((w) => redactSecrets(w, env)) };
  } catch {
    return result(false, "network", "Unexpected error while testing. Try again.");
  }
}
