import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { credentialFingerprint, redactSecrets, runProviderTest } from "./providerTests";

type Reply = { status: number; body?: unknown };
/** Fake fetch: answers by URL substring, records calls (URL + headers) so tests can assert what was sent. */
function fake(routes: Record<string, Reply | Reply[] | "network">) {
  const calls: { url: string; headers: Record<string, string>; method?: string }[] = [];
  const f = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, headers: (init?.headers ?? {}) as Record<string, string>, method: init?.method });
    const key = Object.keys(routes).find((k) => u.includes(k));
    if (!key) throw new Error(`unexpected ${u}`);
    const r = routes[key];
    if (r === "network") throw new TypeError("fetch failed");
    const reply = Array.isArray(r) ? r.shift()! : r;
    return new Response(reply.body === undefined ? "" : JSON.stringify(reply.body), { status: reply.status });
  });
  return { f: f as unknown as typeof fetch, calls };
}
const SESSION = { SESSION_SECRET: "s".repeat(40) };

describe("connection tests: not configured", () => {
  it("never calls the provider without credentials and names what is missing", async () => {
    const { f, calls } = fake({});
    const r = await runProviderTest("google_ads", { GOOGLE_ADS_CLIENT_ID: "x" }, f);
    expect(r).toMatchObject({ ok: false, kind: "not_configured" });
    expect(r.detail).toContain("GOOGLE_ADS_DEVELOPER_TOKEN");
    expect(calls).toHaveLength(0);
  });
  it("unknown provider is not testable", async () => {
    expect((await runProviderTest("ga4", {}, fake({}).f)).ok).toBe(false);
  });
});

describe("Anthropic (official SDK, free calls only)", () => {
  const env = { ANTHROPIC_API_KEY: "sk-ant-test-1234567890abcdef" };
  const ok = { "/v1/models/claude-opus-5-5": { status: 200, body: { type: "model", id: "claude-opus-5-5", display_name: "Claude Opus 5.5", created_at: "2026-01-01T00:00:00Z" } },
    "/v1/messages/count_tokens": { status: 200, body: { input_tokens: 9 } } };
  it("valid key → connected: exact model + Messages API token count (GET + count_tokens only, nothing generated)", async () => {
    const { f, calls } = fake(ok);
    const r = await runProviderTest("anthropic", env, f);
    expect(r).toMatchObject({ ok: true, kind: "ok" });
    expect(r.detail).toContain("claude-opus-5-5");
    expect(calls.map((c) => c.url.replace(/^https:\/\/api\.anthropic\.com/, ""))).toEqual(["/v1/models/claude-opus-5-5", "/v1/messages/count_tokens"]);
    expect(calls.some((c) => /\/v1\/messages(\?|$)/.test(c.url))).toBe(false);
  });
  it("Netlify AI Gateway credentials (billed to Netlify credits) are not the owner's key: not configured, no call made", async () => {
    const { f, calls } = fake(ok);
    const gateway = { ANTHROPIC_API_KEY: "nf-gateway-token-123456", ANTHROPIC_BASE_URL: "https://site.netlify.app/.netlify/ai" };
    expect(await runProviderTest("anthropic", gateway, f)).toMatchObject({ ok: false, kind: "not_configured" });
    expect(calls).toHaveLength(0);
    expect(credentialFingerprint("anthropic", { ...SESSION, ...gateway })).toBe(credentialFingerprint("anthropic", SESSION));
    // Opt-in: ALLOW_NETLIFY_AI_GATEWAY=1 tests (and uses) the gateway.
    const r = await runProviderTest("anthropic", { ...gateway, ALLOW_NETLIFY_AI_GATEWAY: "1" }, f);
    expect(r.ok).toBe(true);
    expect(calls[0].url).toMatch(/^https:\/\/site\.netlify\.app\/\.netlify\/ai\/v1\/models\//);
  });
  it("invalid key → auth failure; message echoing the key is redacted", async () => {
    const { f } = fake({ "/v1/models/": { status: 401, body: { type: "error", error: { type: "authentication_error", message: `invalid x-api-key ${env.ANTHROPIC_API_KEY}` } } } });
    const r = await runProviderTest("anthropic", env, f);
    expect(r).toMatchObject({ ok: false, kind: "auth" });
    expect(r.detail).not.toContain(env.ANTHROPIC_API_KEY);
  });
  it("model not available to the key → not_found (not Connected)", async () => {
    const r = await runProviderTest("anthropic", env, fake({ "/v1/models/": { status: 404, body: { type: "error", error: { type: "not_found_error", message: "model not found" } } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "not_found" });
  });
  it("valid key but no credits → not Connected, with the exact fix", async () => {
    const r = await runProviderTest("anthropic", env, fake({ "/v1/models/claude-opus-5-5": ok["/v1/models/claude-opus-5-5"],
      "/v1/messages/count_tokens": { status: 400, body: { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." } } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "config" });
    expect(r.detail).toMatch(/no credits.*Billing/);
  });
  it("429 → rate limit, 529 → overloaded, network → network", async () => {
    expect((await runProviderTest("anthropic", env, fake({ "/v1/models/": { status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "slow down" } } } }).f)).kind).toBe("rate_limit");
    expect((await runProviderTest("anthropic", env, fake({ "/v1/models/": { status: 529, body: { type: "error", error: { type: "overloaded_error", message: "busy" } } } }).f)).kind).toBe("provider");
    expect((await runProviderTest("anthropic", env, fake({ "/v1/models/": "network" }).f)).kind).toBe("network");
  });
});

describe("WhatsApp", () => {
  const env = { WHATSAPP_TOKEN: "EAAtokentokentokentokentoken", WHATSAPP_PHONE_NUMBER_ID: "123" };
  it("valid → connected with warnings for missing webhook secrets", async () => {
    const r = await runProviderTest("whatsapp", env, fake({ "/123?": { status: 200, body: { display_phone_number: "+91 99999 00000", verified_name: "ScapeMedia", quality_rating: "GREEN" } } }).f);
    expect(r.ok).toBe(true);
    expect(r.detail).toContain("+91 99999 00000");
    expect(r.warnings.join(" ")).toContain("META_APP_SECRET");
  });
  it("expired token (Meta 190/463) → auth with a clear message", async () => {
    const r = await runProviderTest("whatsapp", env, fake({ "/123?": { status: 400, body: { error: { code: 190, error_subcode: 463, message: "Session has expired" } } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "auth" });
    expect(r.detail).toMatch(/expired/);
  });
  it("missing permission (Meta 200) → permission", async () => {
    const r = await runProviderTest("whatsapp", env, fake({ "/123?": { status: 403, body: { error: { code: 200, message: "Requires whatsapp_business_management" } } } }).f);
    expect(r.kind).toBe("permission");
  });
});

describe("Email (Resend)", () => {
  const env = { RESEND_API_KEY: "re_abcdefghijklmnopqrstu", EMAIL_FROM: "ScapeMedia <hello@mail.scapemedia.in>" };
  it("sending-only key is accepted (not a false failure)", async () => {
    const r = await runProviderTest("email", env, fake({ "/domains": { status: 401, body: { name: "restricted_api_key", message: "This API key is restricted to only send emails" } } }).f);
    expect(r).toMatchObject({ ok: true, kind: "ok" });
  });
  it("full key + verified domain → connected", async () => {
    const r = await runProviderTest("email", env, fake({ "/domains": { status: 200, body: { data: [{ name: "mail.scapemedia.in", status: "verified" }] } } }).f);
    expect(r.ok).toBe(true);
  });
  it("domain pending → not connected, tells you to finish DNS", async () => {
    const r = await runProviderTest("email", env, fake({ "/domains": { status: 200, body: { data: [{ name: "mail.scapemedia.in", status: "pending" }] } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "config" });
    expect(r.detail).toMatch(/pending/);
  });
  it("invalid key → failure", async () => {
    const r = await runProviderTest("email", env, fake({ "/domains": { status: 403, body: { name: "invalid_api_key", message: "API key is invalid" } } }).f);
    expect(r.ok).toBe(false);
  });
  it("bad EMAIL_FROM → config error without calling Resend", async () => {
    const { f, calls } = fake({});
    expect((await runProviderTest("email", { ...env, EMAIL_FROM: "nonsense" }, f)).kind).toBe("config");
    expect(calls).toHaveLength(0);
  });
});

describe("Meta Ads", () => {
  const env = { META_ACCESS_TOKEN: "EAAmetametametametametameta" };
  it("token + readable ad accounts → connected", async () => {
    const r = await runProviderTest("meta_ads", env, fake({ "/me?": { status: 200, body: { id: "1", name: "growth-os" } }, "/me/adaccounts": { status: 200, body: { data: [{ id: "act_1", account_status: 1 }, { id: "act_2", account_status: 2 }] } } }).f);
    expect(r).toMatchObject({ ok: true });
    expect(r.detail).toContain("2 ad accounts");
  });
  it("valid token but no ad accounts → not connected (permission)", async () => {
    const r = await runProviderTest("meta_ads", env, fake({ "/me?": { status: 200, body: { id: "1", name: "x" } }, "/me/adaccounts": { status: 200, body: { data: [] } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "permission" });
  });
  it("Meta throttling code 17 → rate limit", async () => {
    const r = await runProviderTest("meta_ads", env, fake({ "/me?": { status: 400, body: { error: { code: 17, message: "User request limit reached" } } } }).f);
    expect(r.kind).toBe("rate_limit");
  });
});

describe("Google Ads", () => {
  const env = { GOOGLE_ADS_DEVELOPER_TOKEN: "devtoken123456", GOOGLE_ADS_CLIENT_ID: "cid", GOOGLE_ADS_CLIENT_SECRET: "csecret123456", GOOGLE_ADS_REFRESH_TOKEN: "1//refreshrefreshrefreshrefresh", GOOGLE_ADS_LOGIN_CUSTOMER_ID: "123-456-7890" };
  it("refresh + listAccessibleCustomers with developer token → connected", async () => {
    const { f, calls } = fake({ "oauth2.googleapis.com/token": { status: 200, body: { access_token: "ya29.accessaccessaccess" } }, "customers:listAccessibleCustomers": { status: 200, body: { resourceNames: ["customers/1", "customers/2"] } } });
    const r = await runProviderTest("google_ads", env, f);
    expect(r).toMatchObject({ ok: true });
    expect(calls[1].headers["developer-token"]).toBe(env.GOOGLE_ADS_DEVELOPER_TOKEN);
    expect(calls[1].headers["login-customer-id"]).toBe("1234567890");
    expect(calls[1].url).toContain("/v26/");
  });
  it("revoked refresh token → auth (invalid_grant)", async () => {
    const r = await runProviderTest("google_ads", env, fake({ "oauth2.googleapis.com/token": { status: 400, body: { error: "invalid_grant" } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "auth" });
    expect(r.detail).toMatch(/expired or revoked/);
  });
  it("developer token not approved → permission with the fix", async () => {
    const r = await runProviderTest("google_ads", env, fake({ "oauth2.googleapis.com/token": { status: 200, body: { access_token: "ya29.x" } },
      "customers:listAccessibleCustomers": { status: 403, body: { error: { code: 403, details: [{ errors: [{ errorCode: { authorizationError: "DEVELOPER_TOKEN_NOT_APPROVED" } }] }] } } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "permission" });
    expect(r.detail).toMatch(/Basic access/);
  });
});

describe("Razorpay", () => {
  const env = { RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_KEY_SECRET: "secretsecretsecret" };
  it("valid test keys → connected, mode shown, nothing charged", async () => {
    const { f, calls } = fake({ "/v1/payments": { status: 200, body: { items: [] } } });
    const r = await runProviderTest("razorpay", env, f);
    expect(r.ok).toBe(true);
    expect(r.detail).toMatch(/test mode/);
    expect(calls[0].method ?? "GET").toBe("GET");
  });
  it("wrong secret → auth", async () => {
    const r = await runProviderTest("razorpay", env, fake({ "/v1/payments": { status: 401, body: { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } } } }).f);
    expect(r.kind).toBe("auth");
  });
  it("provider outage: retried once, then reported", async () => {
    const { f, calls } = fake({ "/v1/payments": [{ status: 503 }, { status: 503 }] });
    const r = await runProviderTest("razorpay", env, f);
    expect(r.kind).toBe("provider");
    expect(calls).toHaveLength(2);
  });
});

describe("Voice (ElevenLabs)", () => {
  const env = { ELEVENLABS_API_KEY: "sk_elevenelevenelevenel", ELEVENLABS_PHONE_NUMBER_ID: "phnum_1" };
  it("key + phone number → connected, no call placed (GET only)", async () => {
    const { f, calls } = fake({ "/v1/convai/phone-numbers/phnum_1": { status: 200, body: { phone_number: "+15550001111", provider: "twilio", assigned_agent: { agent_id: "a" } } } });
    const r = await runProviderTest("voice", env, f);
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].method ?? "GET").toBe("GET");
  });
  it("wrong phone number ID → not found with the fix", async () => {
    const r = await runProviderTest("voice", env, fake({ "/phone-numbers/": { status: 404, body: { detail: { status: "not_found" } } } }).f);
    expect(r).toMatchObject({ ok: false, kind: "not_found" });
  });
  it("key without agents permission → permission", async () => {
    const r = await runProviderTest("voice", env, fake({ "/phone-numbers/": { status: 401, body: { detail: { status: "missing_permissions", message: "missing convai_read" } } } }).f);
    expect(r.kind).toBe("permission");
  });
  it("network failure → retried, then network error", async () => {
    const { f, calls } = fake({ "/phone-numbers/": "network" });
    const r = await runProviderTest("voice", env, f);
    expect(r.kind).toBe("network");
    expect(calls).toHaveLength(2);
  });
});

describe("secret handling", () => {
  it("redacts configured secret values and token-shaped strings", () => {
    const env = { META_ACCESS_TOKEN: "EAAsupersecretsupersecret", RAZORPAY_KEY_SECRET: "rzpsecretvalue" };
    const out = redactSecrets("bad EAAsupersecretsupersecret and rzpsecretvalue and ya29.abcdefghijklmnop", env);
    expect(out).not.toMatch(/supersecret|rzpsecretvalue|ya29\.abc/);
  });
  it("fingerprint changes when credentials change and is not the secret", () => {
    const a = credentialFingerprint("anthropic", { ...SESSION, ANTHROPIC_API_KEY: "sk-ant-one" });
    const b = credentialFingerprint("anthropic", { ...SESSION, ANTHROPIC_API_KEY: "sk-ant-two" });
    expect(a).not.toBe(b);
    expect(a).toHaveLength(16);
    expect(a).not.toContain("sk-ant");
  });
});

describe("Free AI (OpenAI-compatible, Groq default)", () => {
  const env = { ...SESSION, FREE_AI_API_KEY: "gsk_" + "a".repeat(40) };
  const models = (ids: string[]) => ({ status: 200, body: { object: "list", data: ids.map((id) => ({ id })) } });
  it("lists models with a bearer key (GET only) and connects when the default model is there", async () => {
    const { f, calls } = fake({ "api.groq.com/openai/v1/models": models(["openai/gpt-oss-120b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"]) });
    const r = await runProviderTest("free_ai", env, f);
    expect(r).toMatchObject({ ok: true, kind: "ok", warnings: [] });
    expect(calls[0].headers.authorization).toBe(`Bearer ${env.FREE_AI_API_KEY}`);
    expect(calls[0].method).toBeUndefined();
  });
  it("warns about picker models the key can't use", async () => {
    const { f } = fake({ "/models": models(["openai/gpt-oss-120b", "llama-3.1-8b-instant"]) });
    const r = await runProviderTest("free_ai", env, f);
    expect(r.ok).toBe(true);
    expect(r.warnings[0]).toContain("llama-3.3-70b-versatile");
  });
  it("default model missing → not Connected, suggests FREE_AI_MODEL", async () => {
    const { f } = fake({ "generativelanguage.googleapis.com": models(["models/gemini-flash-latest"]) });
    const r = await runProviderTest("free_ai", { ...env, FREE_AI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai/" }, f);
    expect(r).toMatchObject({ ok: false, kind: "not_found" });
    expect(r.detail).toContain("gemini-flash-latest");
  });
  it("FREE_AI_MODEL override is what gets checked", async () => {
    const { f } = fake({ "/models": models(["models/gemini-flash-latest"]) });
    const r = await runProviderTest("free_ai", { ...env, FREE_AI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta/openai", FREE_AI_MODEL: "gemini-flash-latest" }, f);
    expect(r.ok).toBe(true);
  });
  it("bad key → auth; key never echoed; non-https base refused without a call", async () => {
    const { f } = fake({ "/models": { status: 401, body: { error: { message: `Invalid API Key ${env.FREE_AI_API_KEY}` } } } });
    const r = await runProviderTest("free_ai", env, f);
    expect(r).toMatchObject({ ok: false, kind: "auth" });
    expect(r.detail).not.toContain(env.FREE_AI_API_KEY);
    const { f: f2, calls } = fake({});
    expect((await runProviderTest("free_ai", { ...env, FREE_AI_BASE_URL: "http://evil.test/v1" }, f2)).kind).toBe("config");
    expect(calls).toHaveLength(0);
  });
});

describe("Email over SMTP (Hostinger mailbox)", () => {
  const env = { ...SESSION, EMAIL_FROM: "ScapeMedia <hello@scapemedia.in>", SMTP_USER: "hello@scapemedia.in", SMTP_PASSWORD: "mailbox-Pass-123" };
  it("logs in to smtp.hostinger.com:465 over TLS, sends nothing, no HTTP calls", async () => {
    const seen: unknown[] = [];
    const { f, calls } = fake({});
    const r = await runProviderTest("email", env, f, { smtpVerify: async (o) => { seen.push(o); return true; } });
    expect(r).toMatchObject({ ok: true, kind: "ok" });
    expect(seen[0]).toMatchObject({ host: "smtp.hostinger.com", port: 465, secure: true, auth: { user: "hello@scapemedia.in" } });
    expect(calls).toHaveLength(0);
    expect(r.detail).not.toContain(env.SMTP_PASSWORD);
  });
  it("587 uses STARTTLS (requireTLS)", async () => {
    let o: { secure?: boolean; requireTLS?: boolean } = {};
    await runProviderTest("email", { ...env, SMTP_PORT: "587" }, fake({}).f, { smtpVerify: async (x) => { o = x; } });
    expect(o).toMatchObject({ secure: false, requireTLS: true });
  });
  it("wrong password → auth with the fix; password never echoed", async () => {
    const r = await runProviderTest("email", env, fake({}).f, { smtpVerify: async () => { throw Object.assign(new Error(`535 auth failed ${env.SMTP_PASSWORD}`), { code: "EAUTH", responseCode: 535 }); } });
    expect(r).toMatchObject({ ok: false, kind: "auth" });
    expect(r.detail).toContain("SMTP_PASSWORD");
    expect(r.detail).not.toContain(env.SMTP_PASSWORD);
  });
  it("warns when EMAIL_FROM is not the mailbox", async () => {
    const r = await runProviderTest("email", { ...env, EMAIL_FROM: "ScapeMedia <sales@scapemedia.in>" }, fake({}).f, { smtpVerify: async () => true });
    expect(r.warnings[0]).toContain("differs from SMTP_USER");
  });
  it("no SMTP and no Resend → not configured, names both options", async () => {
    const r = await runProviderTest("email", { ...SESSION, EMAIL_FROM: "x <a@b.in>" }, fake({}).f);
    expect(r).toMatchObject({ ok: false, kind: "not_configured" });
    expect(r.detail).toContain("SMTP_USER");
  });
});
