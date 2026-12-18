/* Phase 2 end-to-end test: signed provider webhooks (simulated deliveries using LOCAL TEST secrets),
   consent, billing, portal gating, password change, scheduler + monitoring, CSP.
   Requires the app running with the test secrets from .env.local and the main e2e having run once
   (it reuses the latest "(test …)" client and the "Rahul Sharma" lead).
   Usage: BASE_URL=… OWNER_EMAIL=… OWNER_PASSWORD=… DATABASE_URL=… node tests/e2e/phase2.e2e.cjs */
const { chromium } = require("playwright");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const pg = require("postgres");
const postgres = pg.default ?? pg;

const BASE = process.env.BASE_URL || "http://localhost:3000";
const OWNER = { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD };
const SHOTS = path.resolve(__dirname, "../../docs/screenshots");
const env = Object.fromEntries(fs.readFileSync(path.resolve(__dirname, "../../.env.local"), "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const sql = postgres(process.env.DATABASE_URL || env.DATABASE_URL, { onnotice: () => {} });
const RUN = Date.now().toString(36).slice(-4);
const results = [];
const expect = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); console.log(`PASS  ${name}`); }
  catch (e) { results.push({ name, ok: false, error: e.message }); console.log(`FAIL  ${name}\n      ${e.message.split("\n")[0]}`); throw e; }
}
const hmac = (k, d, enc = "hex") => crypto.createHmac("sha256", k).update(d).digest(enc);
const post = (url, body, headers) => fetch(`${BASE}${url}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
async function login(page, email, password, portal = "admin") {
  await page.goto(`${BASE}/login/${portal}`); await page.fill("input[name=email]", email); await page.fill("input[name=password]", password);
  await page.click("button[type=submit]"); await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
}

/** First sign-in of a login created with a temporary password: must be forced to /change-password, then lands in the app. */
async function firstLogin(page, email, temp, portal = "admin") {
  await page.goto(`${BASE}/login/${portal}`); await page.fill("input[name=email]", email); await page.fill("input[name=password]", temp);
  await page.click("button[type=submit]"); await page.waitForURL(/\/change-password/, { timeout: 15000 });
  await page.goto(`${BASE}/dashboard`); await page.waitForURL(/\/change-password/, { timeout: 10000 }); // cannot skip it
  await page.fill("input[name=current]", temp); await page.fill("input[name=next]", `${temp}-own`); await page.fill("input[name=confirm]", `${temp}-own`);
  await page.click("button[type=submit]"); await page.waitForURL((u) => !u.pathname.startsWith("/change-password"), { timeout: 15000 });
}

(async () => {
  const browser = await chromium.launch(!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(BASE) && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => m.type() === "error" && /Content Security Policy/i.test(m.text()) && errors.push(m.text()));
  const [lead] = await sql`select l.id, l.client_id, l.phone, c.name as client from agency.leads l join agency.clients c on c.id = l.client_id where l.name like 'Rahul Sharma (test %' order by l.created_at desc limit 1`;
  try {
    expect(lead, "Run tests/e2e/growth-os.e2e.cjs first");
    await step("CSP uses a per-request nonce (no unsafe-inline scripts)", async () => {
      const a = (await fetch(`${BASE}/login`)).headers.get("content-security-policy"), b = (await fetch(`${BASE}/login`)).headers.get("content-security-policy");
      expect(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/.test(a) && !/script-src[^;]*unsafe-inline/.test(a), `bad CSP: ${a}`);
      expect(a !== b, "nonce must change per request");
    });
    await step("owner logs in", () => login(page, OWNER.email, OWNER.password));

    await step("WhatsApp webhook: verify handshake + rejects bad signatures", async () => {
      const ok = await fetch(`${BASE}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${env.WHATSAPP_VERIFY_TOKEN}&hub.challenge=12345`);
      expect(ok.status === 200 && (await ok.text()) === "12345", "handshake failed");
      expect((await fetch(`${BASE}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status === 403, "wrong verify token accepted");
      expect((await post("/api/webhooks/whatsapp", "{}", { "x-hub-signature-256": "sha256=deadbeef" })).status === 401, "bad signature accepted");
    });

    const waMsg = (id, text) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field: "messages", value: {
      messaging_product: "whatsapp", metadata: { phone_number_id: "test" }, contacts: [{ wa_id: `91${lead.phone.replace(/\D/g, "").slice(-10)}`, profile: { name: "Rahul" } }],
      messages: [{ from: `91${lead.phone.replace(/\D/g, "").slice(-10)}`, id, timestamp: `${Math.floor(Date.now() / 1000)}`, type: "text", text: { body: text } }] } }] }] });
    await step("signed inbound WhatsApp attaches to the lead, opens the 24h window, records opt-in", async () => {
      const body = waMsg(`wamid.test.${RUN}.1`, "Hi, is the Creta available in white?");
      const r = await post("/api/webhooks/whatsapp", body, { "x-hub-signature-256": `sha256=${hmac(env.META_APP_SECRET, body)}` });
      expect(r.status === 200, `status ${r.status}`);
      const dup = await post("/api/webhooks/whatsapp", body, { "x-hub-signature-256": `sha256=${hmac(env.META_APP_SECRET, body)}` });
      const dj = await dup.json();
      expect(dup.status === 200 && (dj.duplicate === true || dj.inbound === 0), `duplicate delivery must be ignored: ${JSON.stringify(dj)}`);
      const [{ n }] = await sql`select count(*)::int as n from agency.messages where provider_message_id = ${`wamid.test.${RUN}.1`}`;
      expect(n === 1, `expected exactly one stored message for the delivery, got ${n}`);
      const [l] = await sql`select whatsapp_opt_in, last_inbound_whatsapp_at from agency.leads where id = ${lead.id}`;
      expect(l.whatsapp_opt_in && l.last_inbound_whatsapp_at, "lead not updated");
      await page.goto(`${BASE}/leads/${lead.id}`);
      await page.getByText("WhatsApp from contact: Hi, is the Creta available in white?").first().waitFor();
      await page.getByText("24-hour window open: free text allowed.").waitFor();
    });
    await step("free-text reply is attempted and honestly logged as skipped (no WhatsApp API key)", async () => {
      await page.fill("textarea[name=text]", "Yes! White is in stock. Visit on Saturday?");
      await page.getByRole("button", { name: "Send WhatsApp" }).click();
      await page.getByText("WhatsApp not connected").first().waitFor();
      const [m] = await sql`select status, error from agency.messages where lead_id = ${lead.id} and direction = 'outbound' order by created_at desc limit 1`;
      expect(m.status === "skipped", `expected skipped, got ${m.status}`);
      await page.screenshot({ path: path.join(SHOTS, "20-lead-engage-whatsapp.png"), fullPage: true });
    });
    await step("STOP keyword opts the contact out", async () => {
      const body = waMsg(`wamid.test.${RUN}.2`, "STOP");
      await post("/api/webhooks/whatsapp", body, { "x-hub-signature-256": `sha256=${hmac(env.META_APP_SECRET, body)}` });
      const [l] = await sql`select whatsapp_opted_out_at from agency.leads where id = ${lead.id}`;
      expect(l.whatsapp_opted_out_at, "not opted out");
      await page.reload(); await page.getByText("Contact opted out (STOP). Sending is blocked.").waitFor();
    });
    await step("delivery status webhook moves forward only", async () => {
      await sql`insert into agency.messages (agency_id, client_id, lead_id, channel, direction, kind, status, provider_message_id, triggered_by)
                select agency_id, client_id, id, 'whatsapp', 'outbound', 'template', 'sent', ${`wamid.out.${RUN}`}, 'automation' from agency.leads where id = ${lead.id}`;
      const st = (s) => JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: `wamid.out.${RUN}`, status: s, recipient_id: "x" }] } }] }] });
      for (const s of ["read", "delivered"]) await post("/api/webhooks/whatsapp", st(s), { "x-hub-signature-256": `sha256=${hmac(env.META_APP_SECRET, st(s))}` });
      const [m] = await sql`select status from agency.messages where provider_message_id = ${`wamid.out.${RUN}`}`;
      expect(m.status === "read", `expected read (no downgrade), got ${m.status}`);
    });
    await step("consent requires a source", async () => {
      await page.getByRole("button", { name: "Consent", exact: true }).click();
      await page.locator("input[name=call_consent]").check();
      await page.getByRole("button", { name: "Save consent" }).click();
      await page.getByText("Record where consent came from").waitFor();
      await page.fill("input[name=source]", "Verbal consent on call 29 Nov");
      await page.getByRole("button", { name: "Save consent" }).click();
      await page.getByText("Consent saved").waitFor();
    });

    await step("Resend webhook: bounce updates log and unsubscribes", async () => {
      await sql`insert into agency.messages (agency_id, client_id, lead_id, channel, direction, kind, status, provider_message_id, triggered_by)
                select agency_id, client_id, id, 'email', 'outbound', 'email', 'sent', ${`em_${RUN}`}, 'automation' from agency.leads where id = ${lead.id}`;
      const body = JSON.stringify({ type: "email.bounced", created_at: new Date().toISOString(), data: { email_id: `em_${RUN}`, bounce: { message: "Mailbox does not exist" } } });
      const id = `msg_${RUN}`, ts = `${Math.floor(Date.now() / 1000)}`;
      const key = Buffer.from(env.RESEND_WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
      expect((await post("/api/webhooks/resend", body, { "svix-id": id, "svix-timestamp": ts, "svix-signature": "v1,AAAA" })).status === 401, "bad svix signature accepted");
      const r = await post("/api/webhooks/resend", body, { "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${hmac(key, `${id}.${ts}.${body}`, "base64")}` });
      expect(r.status === 200, `status ${r.status}`);
      const [l] = await sql`select email_opted_out_at from agency.leads where id = ${lead.id}`;
      expect(l.email_opted_out_at, "bounce should opt out");
    });

    await step("ElevenLabs post-call webhook stores transcript and creates a human hand-off task", async () => {
      await sql`insert into agency.calls (agency_id, client_id, lead_id, direction, handled_by, status, provider, provider_call_id)
                select agency_id, client_id, id, 'outbound', 'ai', 'queued', 'elevenlabs', ${`conv_${RUN}`} from agency.leads where id = ${lead.id}`;
      const body = JSON.stringify({ type: "post_call_transcription", event_timestamp: Math.floor(Date.now() / 1000), data: { conversation_id: `conv_${RUN}`, status: "done",
        transcript: [{ role: "agent", message: "Namaste, Jammu Motors se baat kar rahi hoon." }, { role: "user", message: "Haan, Creta ke baare mein batao." }],
        metadata: { call_duration_secs: 95 }, analysis: { call_successful: "success", transcript_summary: "Interested in Creta, wants a Saturday test drive.", data_collection_results: { interested: { value: "true" } } } } });
      const ts = `${Math.floor(Date.now() / 1000)}`;
      expect((await post("/api/webhooks/voice", body, { "elevenlabs-signature": `t=${ts},v0=bad` })).status === 401, "bad voice signature accepted");
      expect((await post("/api/webhooks/voice", body, { "elevenlabs-signature": `t=${ts},v0=${hmac(env.ELEVENLABS_WEBHOOK_SECRET, `${ts}.${body}`)}` })).status === 200, "voice webhook failed");
      const [c] = await sql`select status, outcome, transcript from agency.calls where provider_call_id = ${`conv_${RUN}`}`;
      expect(c.status === "completed" && c.outcome === "interested" && c.transcript.includes("Creta"), "call not updated");
      const [t] = await sql`select count(*)::int as n from agency.tasks where lead_id = ${lead.id} and title = 'Review AI call and follow up'`;
      expect(t.n >= 1, "hand-off task missing");
    });

    await step("billing: plan + draft invoice, Razorpay webhook marks paid once (idempotent)", async () => {
      await page.goto(`${BASE}/billing`);
      await page.getByText("Requires API credentials.").waitFor();
      await page.getByRole("button", { name: "New plan" }).click();
      let d = page.locator("dialog[open]");
      await d.locator("input[name=name]").fill(`Growth retainer (test ${RUN})`); await d.locator("input[name=amount]").fill("25000");
      await d.getByRole("button", { name: "Create plan" }).click(); await d.getByText("Plan created (not in Razorpay yet").waitFor(); await d.getByRole("button", { name: "Close" }).click();
      await page.getByRole("button", { name: "New invoice" }).click();
      d = page.locator("dialog[open]");
      await d.locator("select[name=clientId]").selectOption({ label: lead.client });
      await d.locator("input[name=description]").fill(`December ad management (test ${RUN})`); await d.locator("input[name=amount]").fill("18000");
      await d.getByRole("button", { name: "Create invoice" }).click(); await d.getByText("Invoice saved as draft").waitFor(); await d.getByRole("button", { name: "Close" }).click();
      // Simulate Razorpay having issued a payment link for this invoice, then deliver a signed payment_link.paid webhook.
      const [inv] = await sql`update agency.invoices set razorpay_payment_link_id = ${`plink_${RUN}`}, status = 'issued', short_url = 'https://rzp.io/test'
                              where description = ${`December ad management (test ${RUN})`} returning id`;
      const body = JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: `plink_${RUN}`, status: "paid" } } } });
      const h = { "x-razorpay-signature": hmac(env.RAZORPAY_WEBHOOK_SECRET, body), "x-razorpay-event-id": `evt_${RUN}` };
      expect((await post("/api/webhooks/razorpay", body, { ...h, "x-razorpay-signature": "bad" })).status === 401, "bad Razorpay signature accepted");
      expect((await (await post("/api/webhooks/razorpay", body, h)).json()).result === "invoice → paid", "invoice not paid");
      expect((await (await post("/api/webhooks/razorpay", body, h)).json()).result === "duplicate", "duplicate event not ignored");
      const [i] = await sql`select status, paid_at from agency.invoices where id = ${inv.id}`;
      expect(i.status === "paid" && i.paid_at, "invoice status");
      await page.reload(); await page.screenshot({ path: path.join(SHOTS, "21-billing.png"), fullPage: true });
    });

    await step("client portal: billing visible; access gated by subscription when required", async () => {
      const clientEmail = `billing.${RUN}@client.test`;
      await page.goto(`${BASE}/clients/${lead.client_id}?tab=settings`);
      await page.getByRole("button", { name: "Add client login" }).click();
      const d = page.locator("dialog[open]");
      await d.locator("input[name=fullName]").fill("Accounts (test)"); await d.locator("input[name=email]").fill(clientEmail); await d.locator("input[name=password]").fill("Client-pass-456");
      await d.getByRole("button", { name: "Create login" }).click(); await d.getByText("Client login created").waitFor(); await d.getByRole("button", { name: "Close" }).click();
      await page.locator("input[name=portal_requires_subscription]").check();
      await page.getByRole("button", { name: "Save", exact: true }).last().click();
      await page.waitForTimeout(800);
      const [c] = await sql`select portal_requires_subscription from agency.clients where id = ${lead.client_id}`;
      expect(c.portal_requires_subscription, "gate flag not saved");
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const p2 = await c2.newPage();
      await firstLogin(p2, clientEmail, "Client-pass-456", "client"); await p2.waitForURL(/\/portal/);
      await p2.getByText("Your subscription needs attention").waitFor();
      await p2.goto(`${BASE}/portal/billing`); await p2.getByText(`December ad management (test ${RUN})`).waitFor();
      await c2.close();
      await sql`update agency.clients set portal_requires_subscription = false where id = ${lead.client_id}`;
    });

    await step("member changes password; other sessions are revoked; new password works", async () => {
      const email = `pw.${RUN}@scapemedia.test`;
      await page.goto(`${BASE}/settings`); await page.getByRole("button", { name: "Add team login" }).click();
      const d = page.locator("dialog[open]");
      await d.locator("input[name=fullName]").fill(`PW Test ${RUN}`); await d.locator("input[name=email]").fill(email); await d.locator("input[name=password]").fill("Member-pass-123");
      await d.getByRole("button", { name: "Add login" }).click(); await d.getByText("Login added").waitFor();
      const a = await browser.newContext(), b = await browser.newContext();
      const pa = await a.newPage(), pb = await b.newPage();
      await firstLogin(pa, email, "Member-pass-123"); await login(pb, email, "Member-pass-123-own");
      await pa.goto(`${BASE}/settings?tab=account`);
      await pa.fill("input[name=current]", "Member-pass-123-own"); await pa.fill("input[name=next]", "New-member-pass-2026"); await pa.fill("input[name=confirm]", "New-member-pass-2026");
      await pa.getByRole("button", { name: "Change password" }).click(); await pa.getByText("Password changed").waitFor();
      await pb.goto(`${BASE}/dashboard`); await pb.waitForURL(/\/login/);
      const c = await browser.newContext(); const pc = await c.newPage(); await login(pc, email, "New-member-pass-2026");
      await a.close(); await b.close(); await c.close();
    });

    await step("scheduler records job runs; health endpoint reports details only with token", async () => {
      const r = await fetch(`${BASE}/api/cron`, { method: "POST", headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
      expect(r.status === 200, `cron ${r.status}`);
      const pub = await (await fetch(`${BASE}/api/health`)).json();
      expect(pub.ok && !("migrations" in pub), "public health must not leak details");
      const det = await (await fetch(`${BASE}/api/health`, { headers: { authorization: `Bearer ${env.HEALTH_TOKEN}` } })).json();
      expect(det.migrations?.n >= 3 && det.cronStale === false, `detailed health: ${JSON.stringify(det)}`);
      await page.goto(`${BASE}/settings?tab=system`);
      await page.getByText("automations.scheduled").first().waitFor();
      await page.screenshot({ path: path.join(SHOTS, "22-system-monitoring.png"), fullPage: true });
    });

    await step("integrations page shows webhook URLs and honest status", async () => {
      await page.goto(`${BASE}/integrations`);
      await page.getByText("/api/webhooks/whatsapp").first().waitFor();
      await page.screenshot({ path: path.join(SHOTS, "23-integrations-phase2.png"), fullPage: true });
    });
    await step("no uncaught errors or CSP violations", async () => expect(errors.length === 0, errors.join(" | ")));
  } catch { /* reported */ } finally {
    await browser.close(); await sql.end();
    const failed = results.filter((r) => !r.ok);
    fs.writeFileSync(process.env.RESULTS_FILE || path.resolve(__dirname, "../../docs/e2e-phase2-results.json"), JSON.stringify({ at: new Date().toISOString(), base: BASE, note: "Provider webhooks are simulated with local test secrets; no live provider was contacted.", results }, null, 2));
    console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
    process.exit(failed.length ? 1 : 0);
  }
})();
