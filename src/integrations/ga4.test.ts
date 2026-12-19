import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { accessToken, clearGa4TokenCache, propertyTraffic, readServiceAccount, signJwt } from "./ga4";
import { redactSecrets, runProviderTest } from "./providerTests";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const SA = { type: "service_account", client_email: "growth-os@test-project.iam.gserviceaccount.com", private_key: PEM };
const ENV = { GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify(SA) };

type Reply = { status: number; body?: unknown };
function fake(routes: Record<string, Reply | Reply[]>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const key = Object.keys(routes).find((k) => String(url).includes(k));
    if (!key) throw new Error(`unexpected ${String(url)}`);
    const r = routes[key]; const reply = Array.isArray(r) ? r.shift()! : r;
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  });
  return { f: f as unknown as typeof fetch, calls };
}
const TOKEN = { "oauth2.googleapis.com/token": { status: 200, body: { access_token: "ya29.test-token", expires_in: 3600 } } };

beforeEach(() => clearGa4TokenCache());

describe("GA4 service account", () => {
  it("reads raw JSON or base64 JSON; rejects garbage", () => {
    expect(readServiceAccount(ENV)?.client_email).toBe(SA.client_email);
    expect(readServiceAccount({ GOOGLE_SERVICE_ACCOUNT_JSON: Buffer.from(JSON.stringify(SA)).toString("base64") })?.client_email).toBe(SA.client_email);
    expect(readServiceAccount({ GOOGLE_SERVICE_ACCOUNT_JSON: "not a key" })).toBeNull();
    expect(readServiceAccount({})).toBeNull();
  });
  it("signs an RS256 JWT for the token endpoint with the read-only scope (verifiable with the public key)", () => {
    const jwt = signJwt(readServiceAccount(ENV)!, 1_800_000_000);
    const [h, c, s] = jwt.split(".");
    expect(crypto.createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(claims).toMatchObject({ iss: SA.client_email, aud: "https://oauth2.googleapis.com/token", scope: "https://www.googleapis.com/auth/analytics.readonly", exp: 1_800_003_600 });
  });
  it("caches the access token and refreshes it shortly before expiry", async () => {
    const { f, calls } = fake({ "oauth2.googleapis.com/token": [{ status: 200, body: { access_token: "a", expires_in: 3600 } }, { status: 200, body: { access_token: "b", expires_in: 3600 } }] });
    expect(await accessToken(ENV, f, 0)).toBe("a");
    expect(await accessToken(ENV, f, 60_000)).toBe("a"); // cached
    expect(calls).toHaveLength(1);
    expect(await accessToken(ENV, f, 3_550_000)).toBe("b"); // within 60 s of expiry → refreshed
    expect(calls).toHaveLength(2);
  });
});

describe("GA4 connection test", () => {
  it("valid key + readable property → Connected", async () => {
    const { f, calls } = fake({ ...TOKEN, "accountSummaries": { status: 200, body: { accountSummaries: [{ propertySummaries: [{ property: "properties/312345678", displayName: "Client site" }] }] } } });
    const r = await runProviderTest("ga4", ENV, f);
    expect(r).toMatchObject({ ok: true, kind: "ok" });
    expect(r.detail).toContain("312345678");
    expect((calls[1].init?.headers as Record<string, string>).authorization).toBe("Bearer ya29.test-token");
  });
  it("valid key but no property shared → permission, names the email to add", async () => {
    const r = await runProviderTest("ga4", ENV, fake({ ...TOKEN, "accountSummaries": { status: 200, body: {} } }).f);
    expect(r).toMatchObject({ ok: false, kind: "permission" });
    expect(r.detail).toContain(SA.client_email);
  });
  it("revoked key (invalid_grant) → auth", async () => {
    const r = await runProviderTest("ga4", ENV, fake({ "oauth2.googleapis.com/token": { status: 400, body: { error: "invalid_grant" } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "auth" });
  });
  it("Admin API not enabled → permission with the fix", async () => {
    const r = await runProviderTest("ga4", ENV, fake({ ...TOKEN, "accountSummaries": { status: 403, body: { error: { status: "PERMISSION_DENIED", message: "Google Analytics Admin API has not been used in project 1 before or it is disabled" } } } }).f);
    expect(r.kind).toBe("permission");
    expect(r.detail).toMatch(/not enabled/);
  });
  it("invalid key JSON → config error without calling Google", async () => {
    const { f, calls } = fake({});
    expect((await runProviderTest("ga4", { GOOGLE_SERVICE_ACCOUNT_JSON: "{}" }, f)).kind).toBe("config");
    expect(calls).toHaveLength(0);
  });
});

describe("GA4 report data", () => {
  it("maps totals and channels, and caches for 30 minutes", async () => {
    const { f, calls } = fake({ ...TOKEN, ":runReport": [
      { status: 200, body: { rows: [{ metricValues: [{ value: "1200" }, { value: "900" }, { value: "700" }, { value: "0.61" }] }] } },
      { status: 200, body: { rows: [{ dimensionValues: [{ value: "Organic Search" }], metricValues: [{ value: "500" }] }, { dimensionValues: [{ value: "Paid Social" }], metricValues: [{ value: "650" }] }] } },
    ] });
    const t = await propertyTraffic("312345678", 30, ENV, f, 1_000);
    expect(t).toMatchObject({ sessions: 1200, users: 900, newUsers: 700, engagementRate: 0.61 });
    expect(t.channels[0]).toEqual({ label: "Paid Social", value: 650 });
    expect(JSON.parse(String(calls[1].init?.body)).dateRanges[0]).toEqual({ startDate: "30daysAgo", endDate: "yesterday" });
    await propertyTraffic("312345678", 30, ENV, f, 60_000);
    expect(calls.filter((c) => c.url.includes(":runReport"))).toHaveLength(2); // second call served from cache
  });
  it("rejects a malformed property ID without calling Google", async () => {
    await expect(propertyTraffic("abc", 30, ENV, fake({}).f)).rejects.toThrow(/6–12 digits/);
  });
});

describe("secret handling", () => {
  it("a private key in any message is redacted", () => {
    expect(redactSecrets(`oops ${PEM} end`, {})).not.toContain("PRIVATE KEY");
  });
});
