import "server-only";
import crypto from "node:crypto";

/**
 * Google Analytics 4 via a service account (no user OAuth): JWT bearer grant → access token (cached, refreshed before expiry),
 * Admin API accountSummaries for the connection test, Data API runReport for client reports. Read-only scope only.
 * Docs: developers.google.com/analytics/devguides/reporting/data/v1 and /config/admin/v1
 */
const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;
export type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

/** GOOGLE_SERVICE_ACCOUNT_JSON may be the raw JSON key or its base64 (easier to paste into hosting panels). */
export function readServiceAccount(env: Env = process.env): ServiceAccount | null {
  const raw = env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  const text = raw.startsWith("{") ? raw : (() => { try { return Buffer.from(raw, "base64").toString("utf8"); } catch { return ""; } })();
  try {
    const j = JSON.parse(text) as Partial<ServiceAccount> & { type?: string };
    if (!j.client_email || !j.private_key) return null;
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, "\n"), token_uri: j.token_uri };
  } catch { return null; }
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");
export function signJwt(sa: ServiceAccount, now = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = crypto.createSign("RSA-SHA256").update(`${header}.${claims}`).sign(sa.private_key);
  return `${header}.${claims}.${b64url(sig)}`;
}

let cached: { email: string; token: string; exp: number } | null = null;
export class Ga4Error extends Error { constructor(public kind: "auth" | "permission" | "not_found" | "rate_limit" | "provider" | "network" | "config", message: string) { super(message); } }

async function getJson(f: Fetch, url: string, init: RequestInit): Promise<{ status: number; json: Record<string, unknown> | null }> {
  try {
    const r = await f(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return { status: r.status, json: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  } catch { throw new Ga4Error("network", "Could not reach Google (network error or timeout)"); }
}

export async function accessToken(env: Env = process.env, f: Fetch = fetch, now = Date.now()): Promise<string> {
  const sa = readServiceAccount(env);
  if (!sa) throw new Ga4Error("config", "GOOGLE_SERVICE_ACCOUNT_JSON is missing or not a valid service-account key");
  if (cached && cached.email === sa.client_email && cached.exp - 60_000 > now) return cached.token;
  let assertion: string;
  try { assertion = signJwt(sa, Math.floor(now / 1000)); } catch { throw new Ga4Error("config", "The service-account private key could not be read"); }
  const r = await getJson(f, "https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString() });
  const token = typeof r.json?.access_token === "string" ? r.json.access_token : null;
  if (r.status !== 200 || !token) {
    const err = String(r.json?.error ?? "");
    if (err === "invalid_grant") throw new Ga4Error("auth", "Google rejected the service-account key (deleted, disabled or clock skew). Create a new key.");
    if (r.status === 429) throw new Ga4Error("rate_limit", "Google token endpoint rate limit reached. Try again later.");
    throw new Ga4Error(r.status >= 500 ? "provider" : "auth", `Google OAuth ${r.status}${err ? `: ${err}` : ""}`);
  }
  cached = { email: sa.client_email, token, exp: now + Number(r.json?.expires_in ?? 3600) * 1000 };
  return token;
}
export function clearGa4TokenCache() { cached = null; }

function apiFailure(api: string, status: number, json: Record<string, unknown> | null): Ga4Error {
  const err = (json?.error ?? {}) as { message?: string; status?: string };
  const m = err.message ? `: ${err.message.slice(0, 200)}` : "";
  if (status === 401) return new Ga4Error("auth", `${api} rejected the token${m}`);
  if (status === 403) return new Ga4Error("permission", err.status === "PERMISSION_DENIED" && /has not been used|disabled/i.test(err.message ?? "")
    ? `${api} is not enabled in the Google Cloud project. Enable it, then test again.` : `${api}: the service account lacks access${m}`);
  if (status === 404) return new Ga4Error("not_found", `${api}: property not found${m}`);
  if (status === 429) return new Ga4Error("rate_limit", `${api} quota reached. Try again later.`);
  return new Ga4Error(status >= 500 ? "provider" : "config", `${api} HTTP ${status}${m}`);
}

/** Connection test: which GA4 properties the service account can read (Admin API, read-only). */
export async function listAccessibleProperties(env: Env = process.env, f: Fetch = fetch): Promise<{ id: string; name: string }[]> {
  const token = await accessToken(env, f);
  const r = await getJson(f, "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200", { headers: { authorization: `Bearer ${token}` } });
  if (r.status !== 200) throw apiFailure("Google Analytics Admin API", r.status, r.json);
  const sums = (r.json?.accountSummaries ?? []) as { propertySummaries?: { property?: string; displayName?: string }[] }[];
  return sums.flatMap((s) => s.propertySummaries ?? []).map((p) => ({ id: String(p.property ?? "").replace("properties/", ""), name: p.displayName ?? "" })).filter((p) => p.id);
}

export type Ga4Traffic = { propertyId: string; days: number; sessions: number; users: number; newUsers: number; engagementRate: number; channels: { label: string; value: number }[] };
const reportCache = new Map<string, { at: number; data: Ga4Traffic }>();

/** Website traffic for a client report (Data API runReport). Cached 30 minutes per property and period. */
export async function propertyTraffic(propertyId: string, days: number, env: Env = process.env, f: Fetch = fetch, now = Date.now()): Promise<Ga4Traffic> {
  if (!/^[0-9]{6,12}$/.test(propertyId)) throw new Ga4Error("config", "GA4 property ID must be 6–12 digits");
  const key = `${propertyId}:${days}`;
  const hit = reportCache.get(key);
  if (hit && now - hit.at < 30 * 60_000) return hit.data;
  const token = await accessToken(env, f);
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  const body = (dimensions: { name: string }[]) => JSON.stringify({ dateRanges: [{ startDate: `${days}daysAgo`, endDate: "yesterday" }], dimensions,
    metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "newUsers" }, { name: "engagementRate" }], limit: 10 });
  const totals = await getJson(f, url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body([]) });
  if (totals.status !== 200) throw apiFailure("Google Analytics Data API", totals.status, totals.json);
  const byChannel = await getJson(f, url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body([{ name: "sessionDefaultChannelGroup" }]) });
  if (byChannel.status !== 200) throw apiFailure("Google Analytics Data API", byChannel.status, byChannel.json);
  type Row = { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] };
  const t = ((totals.json?.rows ?? []) as Row[])[0]?.metricValues ?? [];
  const n = (i: number) => Number(t[i]?.value ?? 0) || 0;
  const data: Ga4Traffic = { propertyId, days, sessions: n(0), users: n(1), newUsers: n(2), engagementRate: n(3),
    channels: ((byChannel.json?.rows ?? []) as Row[]).map((r) => ({ label: r.dimensionValues?.[0]?.value ?? "(other)", value: Number(r.metricValues?.[0]?.value ?? 0) || 0 }))
      .sort((a, b) => b.value - a.value).slice(0, 6) };
  reportCache.set(key, { at: now, data });
  return data;
}
