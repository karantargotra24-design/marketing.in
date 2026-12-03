/* Subscription & entitlement engine end-to-end test.
   Super Admin creates plans, assigns one to a client, turns modules on/off, overrides limits, suspends; the client sees only what
   the plan includes; a stale/direct request can't bypass a disabled module; expiry and Razorpay webhooks change access; clients stay isolated;
   an Agency Admin can't change entitlements (RLS). Creates its own clients and removes everything afterwards.
   Usage: BASE_URL=… OWNER_EMAIL=… OWNER_PASSWORD=… DATABASE_URL=<admin> node tests/e2e/entitlements.e2e.cjs */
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
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name}`); }
  catch (e) { results.push({ name, ok: false }); console.log(`FAIL  ${name}\n      ${e.message.split("\n")[0]}`); throw e; }
}
const hmac = (k, d) => crypto.createHmac("sha256", k).update(d).digest("hex");
async function login(page, email, password, portal = "admin") {
  await page.goto(`${BASE}/login/${portal}`); await page.fill("input[name=email]", email); await page.fill("input[name=password]", password);
  await page.click("button[type=submit]"); await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
}
async function firstLogin(page, email, temp, portal) {
  await page.goto(`${BASE}/login/${portal}`); await page.fill("input[name=email]", email); await page.fill("input[name=password]", temp);
  await page.click("button[type=submit]"); await page.waitForURL(/\/change-password/, { timeout: 15000 });
  await page.fill("input[name=current]", temp); await page.fill("input[name=next]", `${temp}-own`); await page.fill("input[name=confirm]", `${temp}-own`);
  await page.click("button[type=submit]"); await page.waitForURL((u) => !u.pathname.startsWith("/change-password"), { timeout: 15000 });
}
const navLinks = async (p) => (await p.locator("nav a").allInnerTexts()).map((t) => t.trim());

(async () => {
  const browser = await chromium.launch(!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(BASE) && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const [owner] = await sql`select id, agency_id from agency.profiles where email = ${OWNER.email}`;
  const ag = owner.agency_id;
  const [A] = await sql`insert into agency.clients (agency_id, name) values (${ag}, ${`Ent Motors (test ${RUN})`}) returning id`;
  const [B] = await sql`insert into agency.clients (agency_id, name) values (${ag}, ${`Rival Motors (test ${RUN})`}) returning id`;
  await sql`insert into agency.leads (agency_id, client_id, name, phone) values (${ag}, ${A.id}, ${`Asha Verma (test ${RUN})`}, '+919811100001'), (${ag}, ${A.id}, ${`Vikram Rao (test ${RUN})`}, '+919811100002')`;
  await sql`insert into agency.leads (agency_id, client_id, name, phone) values (${ag}, ${B.id}, ${`Rival lead (test ${RUN})`}, '+919811100003')`;
  const [post] = await sql`insert into agency.content_posts (agency_id, client_id, platform, title, status) values (${ag}, ${A.id}, 'instagram', ${`Diwali offer reel (test ${RUN})`}, 'in_review') returning id`;
  const clientEmail = `ent.${RUN}@client.test`, temp = "Client-pass-789";
  const cctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }); const cp = await cctx.newPage();
  cp.on("pageerror", (e) => errors.push(e.message));
  let pass = false;
  try {
    await step("Super Admin signs in; billing shows plan analytics", async () => {
      await login(page, OWNER.email, OWNER.password);
      await page.goto(`${BASE}/billing`); await page.getByText("Monthly recurring revenue").waitFor();
    });

    await step("creates the suggested plan catalogue (Trial, Starter, Growth, Professional, Enterprise)", async () => {
      const before = await sql`select tier from agency.billing_plans where agency_id = ${ag} and active`;
      if (!before.some((p) => p.tier === "starter")) {
        await page.getByRole("button", { name: /Add suggested plans/ }).click();
        await page.getByRole("button", { name: /Add suggested plans/ }).waitFor({ state: "detached" });
      }
      const tiers = (await sql`select tier from agency.billing_plans where agency_id = ${ag} and active`).map((r) => r.tier);
      for (const t of ["trial", "starter", "growth", "professional", "enterprise"]) expect(tiers.includes(t), `missing ${t}`);
    });

    await step("edits a plan without a developer: Starter drops Website traffic, portal logins limited to 2", async () => {
      const [starter] = await sql`select id, name from agency.billing_plans where agency_id = ${ag} and tier = 'starter' and active limit 1`;
      const row = page.locator("li", { hasText: starter.name }).filter({ has: page.getByRole("button", { name: "Edit" }) }).first();
      await row.getByRole("button", { name: "Edit" }).click();
      const d = page.locator("dialog[open]");
      await d.locator("input[name=f_traffic]").uncheck(); await d.locator("input[name=l_portal_users]").fill("2");
      await d.getByRole("button", { name: "Save plan" }).click(); await d.getByText("Plan saved").waitFor();
      const [p] = await sql`select features, limits from agency.billing_plans where id = ${starter.id}`;
      expect(p.features.traffic === false && p.features.leads === true && p.limits.portal_users === 2, "plan not saved");
      await d.getByRole("button", { name: "Close" }).click();
      await page.screenshot({ path: path.join(SHOTS, "68-billing-plans.png"), fullPage: true });
    });

    await step("client without a plan keeps standard access (nothing taken away)", async () => {
      await page.goto(`${BASE}/clients/${A.id}?tab=access`); await page.getByText("Current access").waitFor();
      expect(await page.getByText("No plan", { exact: true }).first().isVisible(), "state badge");
    });

    await step("assigns Starter (manual activation); access changes immediately", async () => {
      const [starter] = await sql`select id from agency.billing_plans where agency_id = ${ag} and tier = 'starter' and active limit 1`;
      await page.locator("select[name=planId]").selectOption(starter.id);
      await page.locator("select[name=mode]").selectOption("active");
      await page.getByRole("button", { name: "Assign plan" }).click(); await page.getByText(/Starter assigned/).waitFor();
      await page.reload(); await page.getByText("Subscription active").waitFor();
      await page.screenshot({ path: path.join(SHOTS, "69-client-plan-access.png"), fullPage: true });
    });

    await step("seat limit: 2 client logins allowed, the 3rd is refused", async () => {
      for (const i of [1, 2, 3]) {
        await page.goto(`${BASE}/clients/${A.id}?tab=settings`);
        await page.getByRole("button", { name: "Add client login" }).click();
        const d = page.locator("dialog[open]");
        await d.locator("input[name=fullName]").fill(`Ent user ${i}`); await d.locator("input[name=email]").fill(i === 1 ? clientEmail : `ent${i}.${RUN}@client.test`); await d.locator("input[name=password]").fill(temp);
        await d.getByRole("button", { name: "Create login" }).click();
        if (i < 3) await d.getByText("Client login created").waitFor();
        else await d.getByText(/Plan limit reached: Client portal logins 2\/2/).waitFor();
      }
    });

    await step("client sees only entitled modules (Starter: Leads yes, Content approvals no)", async () => {
      await firstLogin(cp, clientEmail, temp, "client");
      await cp.goto(`${BASE}/portal`);
      const nav = await navLinks(cp);
      expect(nav.includes("Leads") && !nav.some((t) => t.startsWith("Content")), `nav: ${nav.join(", ")}`);
      await cp.goto(`${BASE}/portal/leads`); await cp.getByText(`Asha Verma (test ${RUN})`).waitFor();
      expect(!(await cp.getByText(`Rival lead (test ${RUN})`).count()), "another client's lead is visible");
      await cp.goto(`${BASE}/portal/content`); await cp.getByText("Content approvals is locked").waitFor();
      expect(!(await cp.getByText(`Diwali offer reel (test ${RUN})`).count()), "locked content still rendered");
      await cp.screenshot({ path: path.join(SHOTS, "70-portal-locked-module.png"), fullPage: true });
    });

    await step("Super Admin override turns Content approvals on; client can now review", async () => {
      await page.goto(`${BASE}/clients/${A.id}?tab=access`);
      await page.locator("select[name=o_content]").selectOption("on"); await page.locator("input[name=note]").fill(`e2e ${RUN}`);
      await page.getByRole("button", { name: "Save override" }).click(); await page.getByText("Override saved").waitFor();
      await cp.goto(`${BASE}/portal/content`); await cp.getByText(`Diwali offer reel (test ${RUN})`).waitFor();
    });

    await step("server-side enforcement: a stale page / direct request is refused once the module is turned off", async () => {
      // The client has the approval form open; the Super Admin removes the module; the client submits anyway.
      await page.locator("select[name=o_content]").selectOption("off");
      await page.getByRole("button", { name: "Save override" }).click(); await page.getByText("Override saved").waitFor();
      await cp.getByRole("button", { name: "Approve", exact: true }).first().click();
      await cp.getByText(/Content approvals isn't included/).waitFor();
      const [p] = await sql`select status from agency.content_posts where id = ${post.id}`;
      expect(p.status === "in_review", `post changed to ${p.status}`);
    });

    await step("Lead list forced off by override → hidden and locked for the client", async () => {
      await page.locator("select[name=o_leads]").selectOption("off");
      await page.getByRole("button", { name: "Save override" }).click(); await page.getByText("Override saved").waitFor();
      await cp.goto(`${BASE}/portal/leads`); await cp.getByText("Lead list is locked").waitFor();
      expect(!(await navLinks(cp)).includes("Leads"), "Leads still in nav");
    });

    await step("staff actions follow the client's plan: lead forms switched off → creating one is refused on the server", async () => {
      await page.goto(`${BASE}/forms`);
      await sql`update agency.client_entitlements set features = features || '{"lead_forms": false}'::jsonb where client_id = ${A.id}`;
      await page.getByRole("button", { name: /New form/ }).first().click();
      const d = page.locator("dialog[open]");
      await d.locator("select[name=clientId]").selectOption({ label: `Ent Motors (test ${RUN})` });
      await d.locator("input[name=name]").fill(`Blocked form ${RUN}`);
      await d.getByRole("button", { name: "Create form" }).click();
      await d.getByText(/Lead forms & landing pages isn't included/).waitFor();
      await d.getByRole("button", { name: "Close" }).click();
      await sql`update agency.client_entitlements set features = features - 'lead_forms' where client_id = ${A.id}`;
    });

    await step("expiry: past the end date + grace → read-only (view stays, actions stop), data kept", async () => {
      await sql`update agency.client_entitlements set features = '{}'::jsonb where client_id = ${A.id}`; // back to the plan
      await sql`update agency.client_subscriptions set current_end = now() - interval '3 days' where client_id = ${A.id} and source = 'manual' and status = 'active'`;
      await cp.goto(`${BASE}/portal`); await cp.getByText(/renewal payment is overdue/).waitFor(); // grace (7 days)
      await sql`update agency.client_subscriptions set current_end = now() - interval '30 days' where client_id = ${A.id} and source = 'manual' and status = 'active'`;
      await cp.goto(`${BASE}/portal`); await cp.getByText(/Your subscription has ended/).waitFor();
      await cp.goto(`${BASE}/portal/leads`); await cp.getByText(`Asha Verma (test ${RUN})`).waitFor(); // view module kept (read-only policy)
      const [n] = await sql`select count(*)::int n from agency.leads where client_id = ${A.id}`; expect(n.n === 2, "data changed");
    });

    await step("Razorpay webhook (signed) activates a subscription → access restored automatically", async () => {
      const [growth] = await sql`select id from agency.billing_plans where agency_id = ${ag} and tier = 'growth' and active limit 1`;
      const subId = `sub_e2e${RUN}`;
      await sql`insert into agency.client_subscriptions (agency_id, client_id, plan_id, source, status, razorpay_subscription_id) values (${ag}, ${A.id}, ${growth.id}, 'razorpay', 'created', ${subId})`;
      const end = Math.floor(Date.now() / 1000) + 30 * 86400;
      const body = JSON.stringify({ event: "subscription.activated", payload: { subscription: { entity: { id: subId, status: "active", current_end: end } } } });
      const res = await fetch(`${BASE}/api/webhooks/razorpay`, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": hmac(env.RAZORPAY_WEBHOOK_SECRET, body), "x-razorpay-event-id": `evt_ent_${RUN}` }, body });
      expect((await res.json()).result === "subscription → active", "webhook not applied");
      await cp.goto(`${BASE}/portal`);
      expect(!(await cp.getByText(/Your subscription has ended/).count()), "still expired");
      expect((await navLinks(cp)).some((t) => t.startsWith("Content")), "Growth includes content approvals");
      await page.goto(`${BASE}/clients/${A.id}?tab=access`); await page.getByText("Subscription active").waitFor();
    });

    await step("suspend: portal paused immediately, billing still reachable; reactivate restores", async () => {
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "Suspend client" }).click(); await page.getByText(/Suspended: the portal/).waitFor();
      await cp.goto(`${BASE}/portal`); await cp.getByText("Your account is paused. Please contact your agency.").first().waitFor();
      await cp.goto(`${BASE}/portal/billing`); await cp.getByRole("heading", { name: "Billing" }).waitFor();
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "Reactivate client" }).click(); await page.getByText(/Active\. Suspending pauses/).waitFor();
      await cp.goto(`${BASE}/portal`); expect(!(await cp.getByText("Your account is paused").count()), "still paused");
    });

    await step("only the Super Admin can change entitlements (RLS): an Agency Admin is refused", async () => {
      const [adm] = await sql`select agency.create_login_user(${`ent-admin.${RUN}@scapemedia.test`}) as id`;
      await sql`insert into agency.profiles (id, agency_id, full_name, role, email) values (${adm.id}, ${ag}, 'Ent Admin (test)', 'admin', ${`ent-admin.${RUN}@scapemedia.test`})`;
      const tryAs = (q) => sql.begin(async (tx) => {
        await tx.unsafe("set local role authenticated");
        await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: adm.id, role: "authenticated" })}, true)`;
        return q(tx);
      }).then(() => "allowed", (e) => e.message);
      const r1 = await tryAs((tx) => tx`insert into agency.client_entitlements (client_id, agency_id, features) values (${B.id}, ${ag}, '{"ai":true}')`);
      const r2 = await tryAs((tx) => tx`update agency.clients set access_status = 'suspended' where id = ${B.id}`);
      const r3 = await tryAs(async (tx) => { const r = await tx`update agency.client_subscriptions set status = 'active' where client_id = ${A.id} returning id`; if (r.length) throw new Error("updated"); });
      expect(r1 !== "allowed", "admin inserted an override"); expect(/Super Admin/.test(r2), `admin suspended a client: ${r2}`);
      expect(r3 === "allowed", `subscription update not silently filtered: ${r3}`); // restrictive policy → 0 rows affected
      await sql`delete from agency.profiles where id = ${adm.id}`; await sql`delete from auth.users where id = ${adm.id}`;
    });

    await step("every Super Admin change is in the audit log", async () => {
      const acts = (await sql`select distinct action from agency.audit_logs where entity_id in (${A.id}) or action like 'billing.plan%'`).map((r) => r.action);
      for (const a of ["entitlement.plan.assign", "entitlement.override.set", "client.suspend", "client.reactivate", "billing.plan.update"]) expect(acts.includes(a), `missing audit ${a}`);
    });

    await step("no page errors", async () => { expect(errors.length === 0, errors.join(" | ")); });
    pass = true;
  } finally {
    // Clean up: logins, clients (cascades leads, posts, subscriptions, overrides), webhook event.
    const users = await sql`select user_id from agency.client_users where client_id in (${A.id}, ${B.id})`;
    const ids = users.map((u) => u.user_id);
    if (ids.length) { await sql`delete from agency.sessions where user_id in ${sql(ids)}`; await sql`delete from agency.credentials where user_id in ${sql(ids)}`; await sql`delete from agency.client_users where user_id in ${sql(ids)}`;
      await sql`delete from agency.profiles where id in ${sql(ids)}`; await sql`delete from auth.users where id in ${sql(ids)}`; }
    await sql`delete from agency.clients where id in (${A.id}, ${B.id})`;
    await sql`delete from agency.billing_events where provider_event_id = ${`evt_ent_${RUN}`}`;
    await browser.close(); await sql.end();
    console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed (test data removed)`);
    process.exit(pass ? 0 : 1);
  }
})();
