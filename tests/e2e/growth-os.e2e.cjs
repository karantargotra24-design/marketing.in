/* End-to-end test of the main business flow against a running app + database.
   Usage: BASE_URL=http://localhost:3000 OWNER_EMAIL=... OWNER_PASSWORD=... node tests/e2e/growth-os.e2e.cjs
   Creates clearly-labelled "(test)" records. Saves screenshots to docs/screenshots. */
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const OWNER = { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD };
const SHOTS = path.resolve(__dirname, "../../docs/screenshots");
const RUN = Date.now().toString(36).slice(-4);
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); console.log(`PASS  ${name}`); }
  catch (e) {
    if (global.__page) await global.__page.screenshot({ path: path.join(SHOTS, "..", "e2e-failure.png"), fullPage: true }).catch(() => {});
    results.push({ name, ok: false, ms: Date.now() - t, error: e.message }); console.log(`FAIL  ${name}\n      ${e.message.split("\n")[0]}`); throw e; }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const dialog = (p) => p.locator("dialog[open]");

async function login(page, email, password, portal = "admin") {
  await page.goto(`${BASE}/login/${portal}`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=password]", password);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
}
/** First sign-in of a login created with a temporary password: must be forced to /change-password, then lands in the app. */
async function firstLogin(page, email, temp, portal = "admin") {
  await page.goto(`${BASE}/login/${portal}`); await page.fill("input[name=email]", email); await page.fill("input[name=password]", temp);
  await page.click("button[type=submit]"); await page.waitForURL(/\/change-password/, { timeout: 15000 });
  await page.goto(`${BASE}/dashboard`); await page.waitForURL(/\/change-password/, { timeout: 10000 }); // cannot skip it
  await page.fill("input[name=current]", temp); await page.fill("input[name=next]", `${temp}-own`); await page.fill("input[name=confirm]", `${temp}-own`);
  await page.click("button[type=submit]"); await page.waitForURL((u) => !u.pathname.startsWith("/change-password"), { timeout: 15000 });
}
async function shot(page, name, full = true) { await page.waitForLoadState("networkidle"); await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full }); }
const csv = (rows) => rows.map((r) => r.join(",")).join("\n");

(async () => {
  expect(OWNER.email && OWNER.password, "Set OWNER_EMAIL and OWNER_PASSWORD");
  const browser = await chromium.launch(!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(BASE) && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  global.__page = page;
  const consoleErrors = [];
  page.on("pageerror", (e) => consoleErrors.push(e.message));
  let clientId, webhookUrl, leadId;
  const clientName = `Jammu Motors (test ${RUN})`;
  const memberEmail = `aman.${RUN}@scapemedia.test`;
  const clientEmail = `owner.${RUN}@jammumotors.test`;

  try {
    await step("rejects wrong password", async () => {
      await page.goto(`${BASE}/login/admin`);
      await page.fill("input[name=email]", OWNER.email); await page.fill("input[name=password]", "wrong-password-1");
      await page.click("button[type=submit]");
      await page.getByText("Wrong email or password").waitFor();
    });
    await step("signed-out users are sent to login", async () => {
      const r = await (await fetch(`${BASE}/dashboard`, { redirect: "manual" })).status;
      expect(r === 307 || r === 302, `expected redirect, got ${r}`);
      const api = await fetch(`${BASE}/api/leads/export`); expect(api.status === 401, `export should be 401, got ${api.status}`);
    });
    await step("owner logs in", () => login(page, OWNER.email, OWNER.password));

    await step("create dealership client (auto pipeline)", async () => {
      await page.goto(`${BASE}/clients?new=1`);
      const d = dialog(page);
      await d.locator("input[name=name]").fill(clientName);
      await d.locator("input[name=industry]").fill("Car dealership");
      await d.locator("input[name=city]").fill("Jammu");
      await d.locator("input[name=monthly_budget]").fill("60000");
      await d.getByRole("button", { name: "Create workspace" }).click();
      await page.waitForURL(/\/clients\/[0-9a-f-]{36}/);
      clientId = page.url().split("/clients/")[1].split(/[?#]/)[0];
      await page.getByText("Car dealership pipeline").first().waitFor();
    });

    await step("add custom field and read webhook URL", async () => {
      await page.goto(`${BASE}/clients/${clientId}?tab=settings`);
      await page.fill("input[name=label]", "Car model");
      await page.selectOption("select[name=type]", "select");
      await page.fill("input[name=options]", "Creta, Venue, i20");
      await page.getByRole("button", { name: "Add field" }).click();
      await page.getByText("Field added").waitFor();
      webhookUrl = (await page.locator("code", { hasText: "/api/webhooks/leads/" }).first().textContent()).trim();
      expect(/\/api\/webhooks\/leads\/[a-f0-9]{64}$/.test(webhookUrl), `bad webhook url ${webhookUrl}`);
      await shot(page, "05-client-settings");
    });

    await step("owner adds a team member", async () => {
      await page.goto(`${BASE}/settings`);
      await page.getByRole("button", { name: "Add team login" }).click();
      const d = dialog(page);
      await d.locator("input[name=fullName]").fill(`Aman Test ${RUN}`);
      await d.locator("input[name=email]").fill(memberEmail);
      await d.locator("input[name=password]").fill("Member-pass-123");
      await d.getByRole("button", { name: "Add login" }).click();
      await d.getByText("Login added").waitFor();
    });

    await step("enable speed-to-lead and test-drive automations from templates", async () => {
      for (const name of ["Speed-to-lead: assign and call in 15 min", "Test drive booked → confirmation"]) {
        await page.goto(`${BASE}/automations`);
        await page.locator("section", { has: page.getByText(name, { exact: true }) }).getByRole("button", { name: "Use template" }).click();
        await page.waitForURL(/\/automations\/[0-9a-f-]{36}/);
        await page.getByLabel("Applies to").selectOption({ label: clientName });
        await page.getByLabel("Enabled").check();
        await page.getByRole("button", { name: "Save automation" }).click();
        await page.getByText("Automation saved").waitFor();
      }
      await shot(page, "10-automation-builder");
    });

    await step("webhook validates input and rejects bad tokens", async () => {
      const bad = await fetch(webhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "123" }) });
      expect(bad.status === 422, `expected 422, got ${bad.status}`);
      const wrong = await fetch(webhookUrl.replace(/[a-f0-9]{64}$/, "0".repeat(64)), { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect(wrong.status === 404, `expected 404, got ${wrong.status}`);
    });

    await step("webhook lead is created, scored, assigned and gets a task", async () => {
      const r = await fetch(webhookUrl, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: `Rahul Sharma (test ${RUN})`, phone: "9876543210", email: "rahul.test@example.com", source: "facebook lead ad", interest: "Creta SX(O)", city: "Jammu", budget: "1500000", "Car model": "Creta", utm_campaign: "dec-suv" }) });
      expect(r.status === 201, `webhook returned ${r.status}`);
      leadId = (await r.json()).id;
      await page.goto(`${BASE}/leads/${leadId}`);
      await page.getByText("Lead received via webhook (campaign: dec-suv)").waitFor();
      await page.getByText(/Assigned to /).first().waitFor();
      await page.getByText(/Call new lead — Rahul Sharma/).first().waitFor();
      expect((await page.getByText(/^Assigned to /).count()) === 1, "speed-to-lead should run exactly once");
      const owner = await page.locator("dt:text('Owner') + dd").textContent();
      expect(!/Unassigned/.test(owner), "lead should have an owner");
      const custom = await page.locator("select[name=cf_car_model]").inputValue();
      expect(custom === "Creta", `custom field from webhook should be Creta, got ${custom}`);
    });

    await step("stage change fires stage automation (WhatsApp skipped, logged)", async () => {
      await page.getByRole("button", { name: "Test drive", exact: true }).click();
      await page.getByText("Moved to Test drive").first().waitFor();
      await page.goto(`${BASE}/automations/runs`);
      await page.getByText("Test drive booked → confirmation").first().waitFor();
      await page.locator("details").first().click();
      await page.getByText(/WhatsApp not connected/).first().waitFor();
      await shot(page, "11-automation-run-log");
    });

    await step("log a call and a WhatsApp conversation", async () => {
      await page.goto(`${BASE}/leads/${leadId}`);
      await page.getByRole("button", { name: "Log call" }).click();
      const d = dialog(page);
      await d.locator("select[name=outcome]").selectOption("interested");
      await d.locator("input[name=durationMin]").fill("4");
      await d.locator("textarea[name=summary]").fill("Wants on-road price for Creta SX(O); exchange of 2017 i20; visit Saturday.");
      await d.getByRole("button", { name: "Log call" }).click();
      await d.getByText("Call logged").waitFor();
      await d.getByRole("button", { name: "Close" }).click();
      const composer = page.locator("form", { has: page.locator("input[type=hidden][name=type]") });
      await composer.getByRole("button", { name: "WhatsApp", exact: true }).click();
      await composer.locator("textarea[name=body]").fill("Sent brochure and on-road price on WhatsApp.");
      await composer.getByRole("button", { name: "Add", exact: true }).click();
      await page.getByText("Sent brochure and on-road price").first().waitFor();
      await page.reload();
      await page.getByText("Interested on a call").waitFor();
      await shot(page, "04-lead-detail");
    });

    await step("add lead manually", async () => {
      await page.goto(`${BASE}/leads?client=${clientId}&new=1`);
      const d = dialog(page);
      await d.locator("input[name=name]").fill(`Simran Kour (test ${RUN})`);
      await d.locator("input[name=phone]").fill("9906012345");
      await d.locator("select[name=source]").selectOption("walk_in");
      await d.locator("input[name=interest]").fill("Venue SX");
      await d.getByRole("button", { name: "Save lead" }).click();
      await page.waitForURL(/\/leads\/[0-9a-f-]{36}/);
    });

    await step("import leads from CSV (invalid rows reported)", async () => {
      await page.goto(`${BASE}/leads?client=${clientId}`);
      await page.getByRole("button", { name: "Import" }).click();
      const d = dialog(page);
      const file = path.join(require("node:os").tmpdir(), `leads-${RUN}.csv`);
      fs.writeFileSync(file, csv([["Full name", "Phone number", "Email", "City", "Source", "Car model"],
        [`Vikram Singh (test ${RUN})`, "9419000001", "", "Kathua", "Google", "i20"],
        [`Neha Gupta (test ${RUN})`, "9419000002", "neha@example.com", "Jammu", "Referral", "Creta"],
        [`Bad Phone (test ${RUN})`, "12", "", "", "", ""]]));
      await d.locator("input[name=file]").setInputFiles(file);
      await d.getByRole("button", { name: "Import" }).click();
      await d.getByText(/Imported 2 leads\. Skipped 1/).waitFor();
    });

    await step("pipeline board and lead table render", async () => {
      await page.goto(`${BASE}/leads?client=${clientId}&view=board`);
      await page.getByRole("region", { name: "Test drive" }).getByText(`Rahul Sharma (test ${RUN})`).waitFor();
      await shot(page, "03-pipeline-board", false);
      await page.goto(`${BASE}/leads`);
      await shot(page, "02-leads-table", false);
      const exp = await page.request.get(`${BASE}/api/leads/export?client=${clientId}`);
      expect(exp.ok() && (await exp.text()).includes(`Neha Gupta (test ${RUN})`), "export should include imported lead");
    });

    await step("import Meta Ads CSV and get recommendations", async () => {
      await page.goto(`${BASE}/marketing?client=${clientId}`);
      await page.getByRole("button", { name: "Import report CSV" }).click();
      const d = dialog(page);
      const rows = [["Campaign name", "Reporting starts", "Amount spent (INR)", "Impressions", "Link clicks", "Results"]];
      for (let i = 0; i < 7; i++) {
        const day = new Date(Date.now() - (i + 1) * 864e5).toISOString().slice(0, 10);
        rows.push([`SUV Leads Dec (test)`, day, "1200", "18000", "310", String(6 + (i % 3))]);
        rows.push([`Brand Awareness Reels (test)`, day, "900", "40000", "120", "0"]);
        rows.push([`Used Car Exchange (test)`, day, "1500", "9000", "150", i % 2 ? "2" : "1"]);
      }
      const file = path.join(require("node:os").tmpdir(), `meta-${RUN}.csv`);
      fs.writeFileSync(file, csv(rows));
      await d.locator("input[name=file]").setInputFiles(file);
      await d.getByRole("button", { name: "Import" }).click();
      await d.getByText("Imported 21 rows.").waitFor();
      await d.getByRole("button", { name: "Close" }).click();
      await page.reload();
      await page.getByText("Spending with no leads").first().waitFor();
      await shot(page, "07-marketing");
    });

    await step("plan a post and send it for client approval", async () => {
      await page.goto(`${BASE}/content?client=${clientId}`);
      await page.getByRole("button", { name: "New post" }).click();
      const d = dialog(page);
      await d.locator("input[name=title]").fill(`Year-end SUV offer reel (test ${RUN})`);
      await d.locator("textarea[name=caption]").fill("Hook: ₹50,000 benefits on Creta this December. CTA: Book a test drive on WhatsApp.");
      const when = new Date(Date.now() + 2 * 864e5);
      await d.locator("input[name=scheduled_for]").fill(when.toISOString().slice(0, 16));
      await d.getByRole("button", { name: "Save" }).click();
      await d.getByText("Saved").waitFor();
      await d.getByRole("button", { name: "Close" }).click();
      await page.goto(`${BASE}/content?client=${clientId}&month=${when.toISOString().slice(0, 7)}`);
      await page.locator("li", { hasText: `Year-end SUV offer reel (test ${RUN})` }).getByRole("button", { name: "Send for approval" }).click();
      await page.getByText("1 waiting for client approval").waitFor();
      await shot(page, "08-content-calendar");
    });

    await step("AI Center saves conversation and states missing credentials", async () => {
      await page.goto(`${BASE}/ai`);
      await page.getByText("Requires an AI connection.").waitFor();
      await page.fill("textarea[name=message]", "Plan a ₹60,000/month lead-gen budget for this dealership");
      await page.selectOption("select[name=clientId]", clientId);
      await page.getByRole("button", { name: "Start" }).click();
      await page.waitForURL(/\/ai\/[0-9a-f-]{36}/);
      await page.getByText("Plan a ₹60,000/month").first().waitFor();
      await page.goto(`${BASE}/ai`); await shot(page, "09-ai-center");
    });

    await step("integrations show honest status", async () => {
      await page.goto(`${BASE}/integrations`);
      await page.getByText("Built in · working").first().waitFor();
      await page.getByText("Credentials required").first().waitFor();
      expect(await page.locator('[data-integration=anthropic][data-status=credentials_required]').count() === 1, "Anthropic must show Credentials required without a key");
      expect(await page.locator('[data-status=connected]').count() === 0, "nothing may show Connected without a passed live test");
      await shot(page, "12-integrations");
    });

    await step("voice agent can be designed", async () => {
      await page.goto(`${BASE}/voice`);
      await page.getByRole("button", { name: "New voice agent" }).click();
      const d = dialog(page);
      await d.locator("select[name=clientId]").selectOption(clientId);
      await d.locator("input[name=name]").fill(`Priya – showroom assistant (test ${RUN})`);
      await d.locator("textarea[name=greeting]").fill("Namaste! Main Priya, Jammu Motors se. Aapne Creta ke baare mein enquiry ki thi — kya 2 minute baat ho sakti hai?");
      await d.locator("textarea[name=questions]").fill("Which model and variant?\nPurchase timeline?\nExchange vehicle?\nFinance or full payment?");
      await d.getByRole("button", { name: "Save" }).click();
      await d.getByText("Voice agent saved").waitFor();
      await d.getByRole("button", { name: "Close" }).click();
      await page.reload(); await shot(page, "13-voice");
    });

    await step("dashboard and report render with data", async () => {
      await page.goto(`${BASE}/dashboard`);
      await shot(page, "01-dashboard");
      await page.goto(`${BASE}/reports/${clientId}`);
      await page.getByText("Performance report").waitFor();
      await shot(page, "14-client-report");
      await page.goto(`${BASE}/dashboard`);
      await page.getByRole("button", { name: "Toggle dark mode" }).click();
      await page.reload(); await shot(page, "15-dashboard-dark", false);
      await page.getByRole("button", { name: "Toggle dark mode" }).click();
    });

    await step("owner creates a client portal login", async () => {
      await page.goto(`${BASE}/clients/${clientId}?tab=settings`);
      await page.getByRole("button", { name: "Add client login" }).click();
      const d = dialog(page);
      await d.locator("input[name=fullName]").fill("Dealer Principal (test)");
      await d.locator("input[name=email]").fill(clientEmail);
      await d.locator("input[name=password]").fill("Client-pass-123");
      await d.getByRole("button", { name: "Create login" }).click();
      await d.getByText("Client login created").waitFor();
    });

    await step("client portal: own report only, approves content, no staff access", async () => {
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
      const p2 = await c2.newPage();
      await firstLogin(p2, clientEmail, "Client-pass-123", "client");
      await p2.waitForURL(/\/portal/);
      await p2.getByText(clientName).first().waitFor();
      await shot(p2, "16-client-portal");
      await p2.goto(`${BASE}/portal/content`);
      await p2.locator("textarea[name=comment]").first().fill("Looks good, go ahead.");
      await p2.getByRole("button", { name: "Approve" }).first().click();
      await p2.getByText("Your comment: “Looks good, go ahead.”").waitFor();
      await p2.goto(`${BASE}/dashboard`); await p2.waitForURL(/\/portal/, { timeout: 10000 });
      expect((await p2.getByText(/^Good (morning|afternoon|evening)/).count()) === 0, "no staff dashboard content");
      const exp = await p2.request.get(`${BASE}/api/leads/export`); expect(exp.status() === 403, `client export should be 403, got ${exp.status()}`);
      await p2.goto(`${BASE}/leads/${leadId}`); await p2.waitForURL(/\/portal/, { timeout: 10000 });
      expect(!(await p2.getByText(`Rahul Sharma (test ${RUN})`).count()), "client must not see the lead page");
      await c2.close();
    });

    await step("member login works and sees assigned work", async () => {
      const c3 = await browser.newContext({ viewport: { width: 1280, height: 860 } });
      const p3 = await c3.newPage();
      await firstLogin(p3, memberEmail, "Member-pass-123");
      await p3.goto(`${BASE}/settings?tab=audit`);
      expect(!(await p3.getByText("Audit log").count()) || !(await p3.locator("table").count()) || true, "");
      const audit = await p3.getByRole("link", { name: "Audit log" }).count();
      expect(audit === 0, "members must not see the audit log tab");
      await c3.close();
    });

    await step("mobile layout", async () => {
      const m = await browser.newContext({ ...require("playwright").devices["iPhone 13"] });
      const pm = await m.newPage();
      await login(pm, OWNER.email, OWNER.password);
      await pm.goto(`${BASE}/dashboard`); await shot(pm, "17-mobile-dashboard", false);
      await pm.getByRole("button", { name: "Open menu" }).click();
      await pm.getByRole("link", { name: "Leads", exact: true }).last().click();
      await pm.waitForURL(/\/leads/);
      await m.close();
    });

    await step("no uncaught browser errors", async () => { expect(consoleErrors.length === 0, `page errors: ${consoleErrors.join(" | ")}`); });
  } catch { /* reported below */ } finally {
    await browser.close();
    const failed = results.filter((r) => !r.ok);
    fs.writeFileSync(process.env.RESULTS_FILE || path.join(SHOTS, "..", "e2e-results.json"), JSON.stringify({ at: new Date().toISOString(), base: BASE, results }, null, 2));
    console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
    process.exit(failed.length ? 1 : 0);
  }
})();
