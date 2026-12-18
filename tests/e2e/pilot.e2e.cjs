/* Dealership pilot: the complete business workflow for one car dealership, with a second dealership
   proving isolation. Uses clearly-labelled test data. No real messages are sent (providers not connected).
   Usage: BASE_URL=… OWNER_EMAIL=… OWNER_PASSWORD=… DATABASE_URL=… node tests/e2e/pilot.e2e.cjs */
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const pg = require("postgres");
const postgres = pg.default ?? pg;

const BASE = process.env.BASE_URL || "http://localhost:3000";
const OWNER = { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD };
const SHOTS = path.resolve(__dirname, "../../docs/screenshots");
const sql = postgres(process.env.DATABASE_URL, { onnotice: () => {} });
const RUN = Date.now().toString(36).slice(-4);
const results = [];
const expect = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name}`); }
  catch (e) { results.push({ name, ok: false, error: e.message }); console.log(`FAIL  ${name}\n      ${e.message.split("\n")[0]}`); throw e; }
}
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
async function createClient(page, name) {
  await page.goto(`${BASE}/clients?new=1`);
  const d = page.locator("dialog[open]");
  await d.locator("input[name=name]").fill(name); await d.locator("input[name=industry]").fill("Car dealership"); await d.locator("input[name=city]").fill("Jammu");
  await d.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/clients\/[0-9a-f-]{36}/);
  return page.url().split("/clients/")[1].split(/[?#]/)[0];
}
async function addClientLogin(page, clientId, name, email, pw) {
  await page.goto(`${BASE}/clients/${clientId}?tab=settings`);
  await page.getByRole("button", { name: "Add client login" }).click();
  const d = page.locator("dialog[open]");
  await d.locator("input[name=fullName]").fill(name); await d.locator("input[name=email]").fill(email); await d.locator("input[name=password]").fill(pw);
  await d.getByRole("button", { name: "Create login" }).click(); await d.getByText("Client login created").waitFor(); await d.getByRole("button", { name: "Close" }).click();
}

(async () => {
  const browser = await chromium.launch(!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(BASE) && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const pilot = `Pilot Motors (test ${RUN})`, rival = `Rival Autos (test ${RUN})`;
  const sales = { name: `Vikas Salesperson ${RUN}`, email: `vikas.${RUN}@pilotmotors.test`, pw: "Sales-pass-12345" };
  let pilotId, rivalId, webhook, leadId;
  try {
    await step("1. owner creates the dealership workspace (dealership pipeline)", async () => {
      await login(page, OWNER.email, OWNER.password);
      pilotId = await createClient(page, pilot);
      await page.getByText("Car dealership pipeline").first().waitFor();
      rivalId = await createClient(page, rival);
    });
    await step("2. users and permissions: salesperson (member) + dealer principal (client portal)", async () => {
      await page.goto(`${BASE}/settings`); await page.getByRole("button", { name: "Add team login" }).click();
      const d = page.locator("dialog[open]");
      await d.locator("input[name=fullName]").fill(sales.name); await d.locator("input[name=email]").fill(sales.email); await d.locator("input[name=password]").fill(sales.pw);
      await d.getByRole("button", { name: "Add login" }).click(); await d.getByText("Login added").waitFor();
      await addClientLogin(page, pilotId, "Pilot Principal", `principal.${RUN}@pilotmotors.test`, "Principal-pass-1");
      await addClientLogin(page, rivalId, "Rival Principal", `principal.${RUN}@rivalautos.test`, "Rival-pass-12345");
      webhook = (await page.locator("code", { hasText: "/api/webhooks/leads/" }).first().textContent()).trim(); // still on rival settings
      await page.goto(`${BASE}/clients/${pilotId}?tab=settings`);
      webhook = (await page.locator("code", { hasText: "/api/webhooks/leads/" }).first().textContent()).trim();
    });
    await step("3. routing rule: new pilot leads go to the salesperson with a 15-min call task", async () => {
      await page.goto(`${BASE}/automations/new`);
      await page.getByLabel("Name").fill(`Pilot routing ${RUN}`);
      await page.getByLabel("Applies to").selectOption({ label: pilot });
      await page.locator("select[aria-label='Action type']").first().selectOption("assign_owner");
      await page.locator("select").filter({ has: page.locator("option[value=round_robin]") }).first().selectOption("user");
      await page.locator("select").filter({ has: page.getByRole("option", { name: sales.name }) }).first().selectOption({ label: sales.name });
      await page.getByRole("button", { name: "Add action" }).click();
      await page.getByRole("button", { name: "Save automation" }).click();
      await page.waitForURL(/\/automations\/[0-9a-f-]{36}/);
    });
    await step("4-5. lead captured from a Meta lead form with source and consent recorded", async () => {
      const r = await fetch(webhook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        full_name: `Arjun Mehta (pilot ${RUN})`, phone_number: "+91 94190 55555", email: "arjun.pilot@example.com", source: "meta_ads", form_name: "Creta Dec Offer",
        interest: "Creta SX(O) petrol", budget: "1600000", city: "Jammu", whatsapp_consent: "true", call_consent: "true" }) });
      expect(r.status === 201, `webhook ${r.status}`);
      leadId = (await r.json()).id;
      const [l] = await sql`select source, whatsapp_opt_in, whatsapp_opt_in_source, call_consent from agency.leads where id = ${leadId}`;
      expect(l.source === "meta_ads" && l.whatsapp_opt_in && l.call_consent && /Creta Dec Offer/.test(l.whatsapp_opt_in_source), "source/consent not recorded");
    });
    await step("duplicate enquiry is merged, not duplicated", async () => {
      const r = await fetch(webhook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Arjun M", phone: "9419055555", source: "marketplace" }) });
      const j = await r.json();
      expect(r.status === 200 && j.duplicate === true && j.id === leadId, "duplicate not merged");
      const [c] = await sql`select count(*)::int as n from agency.leads where client_id = ${pilotId}`;
      expect(c.n === 1, `expected 1 lead, found ${c.n}`);
    });
    await step("6-7. qualified (score shown) and assigned to the salesperson", async () => {
      await page.goto(`${BASE}/leads/${leadId}`);
      await page.getByText(`Assigned to ${sales.name}`).first().waitFor();
      await page.getByText("Repeat enquiry via webhook (source: marketplace)").first().waitFor();
      const [l] = await sql`select score, score_reasons from agency.leads where id = ${leadId}`;
      expect(l.score >= 40 && l.score_reasons.length >= 5, `expected a qualified (warm+) lead with reasons, score ${l.score}`);
      await page.getByText(`${l.score}`, { exact: true }).first().waitFor(); // score badge rendered
    });
    await step("8. permitted WhatsApp follow-up passes consent policy (provider not connected → logged as skipped)", async () => {
      await page.getByRole("button", { name: "Template" }).click();
      await page.fill("input[name=template]", "creta_offer_followup");
      await page.getByRole("button", { name: "Send WhatsApp" }).click();
      await page.getByText("WhatsApp not connected").first().waitFor();
      const [m] = await sql`select status, error from agency.messages where lead_id = ${leadId} order by created_at desc limit 1`;
      expect(m.status === "skipped" && String(m.error).startsWith("WhatsApp not connected"), `policy should pass; got ${m.status}: ${m.error}`);
    });
    await step("9. communication recorded (call) and follow-up task present", async () => {
      await page.getByRole("button", { name: "Log call" }).click();
      const d = page.locator("dialog[open]");
      await d.locator("select[name=outcome]").selectOption("booked");
      await d.locator("input[name=durationMin]").fill("6");
      await d.locator("textarea[name=summary]").fill("Test drive fixed for Saturday 11am; exchange valuation of 2018 Grand i10.");
      await d.getByRole("button", { name: "Log call" }).click(); await d.getByText("Call logged").waitFor(); await d.getByRole("button", { name: "Close" }).click();
      await page.reload();
      await page.getByText(/Follow up — Arjun Mehta/).first().waitFor();
    });
    await step("10-11. stages New → Contacted → Test drive → Negotiation → Booked, with deal value", async () => {
      for (const s of ["Contacted", "Test drive", "Negotiation"]) { await page.getByRole("button", { name: s, exact: true }).click(); await page.getByText(`Moved to ${s}`).first().waitFor(); }
      await page.fill("input[name=value]", "1585000");
      await page.getByRole("button", { name: "Save", exact: true }).click(); await page.getByText("Lead saved").waitFor();
      await page.getByRole("button", { name: "Booked", exact: true }).click(); await page.getByText("Moved to Booked").first().waitFor();
      const [l] = await sql`select s.kind, l.value from agency.leads l join agency.pipeline_stages s on s.id = l.stage_id where l.id = ${leadId}`;
      expect(l.kind === "won" && Number(l.value) === 1585000, "conversion not recorded");
      await page.screenshot({ path: path.join(SHOTS, "30-pilot-lead-booked.png"), fullPage: true });
    });
    await step("12. client performance report shows the conversion", async () => {
      await page.goto(`${BASE}/reports/${pilotId}`);
      await page.getByText("1 lead converted").waitFor();
      await page.screenshot({ path: path.join(SHOTS, "31-pilot-report.png"), fullPage: true });
    });
    await step("salesperson sees the assigned lead and their task", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await firstLogin(p, sales.email, sales.pw);
      await p.goto(`${BASE}/tasks`); await p.getByText(/Follow up — Arjun Mehta/).first().waitFor();
      await c.close();
    });
    await step("isolation: pilot principal sees only Pilot; rival principal sees nothing of Pilot", async () => {
      const a = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 }); const pa = await a.newPage();
      await firstLogin(pa, `principal.${RUN}@pilotmotors.test`, "Principal-pass-1", "client"); await pa.waitForURL(/\/portal/);
      await pa.getByText(pilot).first().waitFor(); await pa.getByText("1 lead converted").waitFor();
      await pa.screenshot({ path: path.join(SHOTS, "32-pilot-client-portal.png"), fullPage: true });
      await a.close();
      const b = await browser.newContext(); const pb = await b.newPage();
      await firstLogin(pb, `principal.${RUN}@rivalautos.test`, "Rival-pass-12345", "client"); await pb.waitForURL(/\/portal/);
      await pb.getByText(rival).first().waitFor();
      expect((await pb.getByText(pilot).count()) === 0, "rival sees pilot name");
      await pb.goto(`${BASE}/reports/${pilotId}`); await pb.waitForURL(/\/portal/);
      await pb.goto(`${BASE}/leads/${leadId}`); await pb.waitForURL(/\/portal/);
      expect((await pb.getByText("Arjun Mehta").count()) === 0, "rival sees pilot lead");
      const exp = await pb.request.get(`${BASE}/api/leads/export?client=${pilotId}`); expect(exp.status() === 403, "rival export not blocked");
      await b.close();
    });
    await step("no uncaught browser errors", async () => expect(errors.length === 0, errors.join(" | ")));
  } catch { /* reported */ } finally {
    await browser.close(); await sql.end();
    const failed = results.filter((r) => !r.ok);
    fs.writeFileSync(process.env.RESULTS_FILE || path.resolve(__dirname, "../../docs/e2e-pilot-results.json"), JSON.stringify({ at: new Date().toISOString(), base: BASE, note: "Test data; WhatsApp provider not connected, so the permitted follow-up is logged as skipped.", results }, null, 2));
    console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
    process.exit(failed.length ? 1 : 0);
  }
})();
