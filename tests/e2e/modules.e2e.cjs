/* Appointments/calendar, lead forms/landing pages, IST times and Agency Admin assignment.
   Usage: BASE_URL=… OWNER_EMAIL=… OWNER_PASSWORD=… DATABASE_URL=<admin connection> node tests/e2e/modules.e2e.cjs
   Creates its own test client, leads and logins (".test" emails) and deletes them at the end. */
const { chromium, devices } = require("playwright");
const crypto = require("node:crypto");
const pg = require("postgres"); const postgres = pg.default ?? pg;

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const sql = postgres(process.env.DATABASE_URL, { onnotice: () => {}, prepare: false, max: 2 });
const RUN = crypto.randomBytes(3).toString("hex");
const R = []; const expect = (c, m) => { if (!c) throw new Error(m); };
async function step(n, fn) { try { const x = await fn(); R.push({ n, ok: true }); console.log("PASS ", n, x ? `— ${x}` : ""); } catch (e) { R.push({ n, ok: false, e: e.message }); console.log("FAIL ", n, "—", e.message.split("\n")[0]); } }
const hash = (p) => { const s = crypto.randomBytes(16); return `scrypt$16384$8$1$${s.toString("base64")}$${crypto.scryptSync(p, s, 64, { N: 16384, r: 8, p: 1 }).toString("base64")}`; };
async function login(ctx, email, pw, portal = "admin") { const p = await ctx.newPage(); await p.goto(`${BASE}/login/${portal}`); await p.fill("input[name=email]", email); await p.fill("input[name=password]", pw); await p.click("button[type=submit]"); await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }); return p; }
const istInput = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).reduce((a, p) => ({ ...a, [p.type]: p.value }), {});

(async () => {
  const [owner] = await sql`select p.id, p.agency_id from agency.profiles p where p.email = ${process.env.OWNER_EMAIL}`;
  const A = owner.agency_id;
  const [client] = await sql`insert into agency.clients (agency_id, name, industry, pipeline_template) values (${A}, ${"QA Motors " + RUN}, 'Automobile dealership', 'automotive') returning id`;
  await sql`insert into agency.pipeline_stages (agency_id, client_id, key, label, position, kind) values (${A}, ${client.id}, 'new', 'New enquiry', 0, 'open'), (${A}, ${client.id}, 'booked', 'Booked', 1, 'won')`;
  const [stage] = await sql`select id from agency.pipeline_stages where client_id = ${client.id} and key = 'new'`;
  const [lead] = await sql`insert into agency.leads (agency_id, client_id, name, phone, source, stage_id) values (${A}, ${client.id}, ${"QA Lead " + RUN}, '+919800000001', 'website', ${stage.id}) returning id`;
  const mk = async (email, role, pw, clientRole) => {
    const [u] = await sql`select agency.create_login_user(${email}) as id`;
    await sql`insert into agency.credentials (user_id, password_hash) values (${u.id}, ${hash(pw)})`;
    await sql`insert into agency.profiles (id, agency_id, full_name, role, email, must_change_password) values (${u.id}, ${A}, ${email.split("@")[0]}, ${role}, ${email}, false)`;
    if (role === "client") await sql`insert into agency.client_users (user_id, client_id, agency_id, client_role) values (${u.id}, ${client.id}, ${A}, ${clientRole})`;
    return u.id;
  };
  const pw = `Qa-${RUN}-pass-2026!`;
  const aaId = await mk(`qa-aa-${RUN}@scapemedia.test`, "admin", pw);
  await mk(`qa-client-${RUN}@client.test`, "client", pw, "admin");
  const b = await chromium.launch(/^https/.test(BASE) && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const errors = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await login(ctx, process.env.OWNER_EMAIL, process.env.OWNER_PASSWORD); p.on("pageerror", (e) => errors.push(e.message));
    const when = new Date(Date.now() + 2 * 864e5); const t = istInput(when); const local = `${t.year}-${t.month}-${t.day}T10:30`;

    await step("Agency Admin can now own tasks/leads (tenant guard fix)", async () => {
      await sql`insert into agency.tasks (agency_id, client_id, lead_id, title, assignee_id) values (${A}, ${client.id}, ${lead.id}, ${"QA task " + RUN}, ${aaId})`;
      await p.goto(`${BASE}/leads/${lead.id}`); const opts = await p.locator("select[name=assigneeId] option").allTextContents();
      expect(opts.some((o) => o.includes(`qa-aa-${RUN}`)), "Agency Admin missing from assignee list"); return "insert accepted; listed as assignee";
    });
    await step("book a test drive from the lead page (IST time stored correctly)", async () => {
      await p.getByRole("button", { name: "Book appointment" }).click();
      const dlg = p.locator("dialog[open]");
      expect(await dlg.locator("select[name=kind]").inputValue() === "test_drive", "automotive client should default to Test drive");
      await dlg.locator("input[name=title]").fill(`Creta test drive ${RUN}`); await dlg.locator("input[name=startsAt]").fill(local);
      await dlg.locator("input[name=location]").fill("Showroom"); await dlg.getByRole("button", { name: "Book", exact: true }).click();
      await p.locator("dialog[open]").waitFor({ state: "detached", timeout: 15000 });
      const [a] = await sql`select starts_at, ends_at, kind, status, client_id from agency.appointments where lead_id = ${lead.id}`;
      const expectUtc = new Date(`${local}:00+05:30`).toISOString();
      expect(a && new Date(a.starts_at).toISOString() === expectUtc, `stored ${a && new Date(a.starts_at).toISOString()} expected ${expectUtc}`);
      expect(a.client_id === client.id && a.kind === "test_drive" && new Date(a.ends_at) - new Date(a.starts_at) === 30 * 60e3, "client/kind/duration");
      const [act] = await sql`select body from agency.activities where lead_id = ${lead.id} and body like 'Test drive booked%'`; expect(act, "no timeline entry");
      await p.reload(); expect(await p.getByText(`Creta test drive ${RUN}`).count() > 0, "not listed on lead page"); return `${local} IST → ${expectUtc}`;
    });
    await step("calendar lists it (IST 10:30), status can be completed, timeline updated", async () => {
      await p.goto(`${BASE}/calendar?from=${t.year}-${t.month}-${t.day}`);
      const row = p.locator("li[data-appointment]", { hasText: `Creta test drive ${RUN}` }); await row.waitFor();
      expect((await row.innerText()).includes("10:30"), "time not shown in IST");
      await row.getByRole("button", { name: "Done" }).click(); await p.locator(`li[data-status=completed]`, { hasText: `Creta test drive ${RUN}` }).waitFor();
      const [act] = await sql`select 1 from agency.activities where lead_id = ${lead.id} and body like 'Test drive completed%'`; expect(act, "completion not logged");
      return "completed";
    });
    await step("client portal shows upcoming appointments (no internal notes)", async () => {
      await sql`insert into agency.appointments (agency_id, client_id, lead_id, title, kind, starts_at, ends_at, notes) values (${A}, ${client.id}, ${lead.id}, ${"Site visit " + RUN}, 'site_visit', ${when}, ${new Date(when.getTime() + 36e5)}, 'INTERNAL-NOTE-SECRET')`;
      const cctx = await b.newContext(); const cp = await login(cctx, `qa-client-${RUN}@client.test`, pw, "client");
      await cp.goto(`${BASE}/portal`); await cp.waitForLoadState("networkidle"); const txt = `[${new URL(cp.url()).pathname}] ` + await cp.locator("body").innerText();
      expect(txt.includes(`Site visit ${RUN}`), "upcoming appointment missing; page shows: " + txt.slice(0, 300).replace(/\n/g, " | ")); expect(!txt.includes("INTERNAL-NOTE-SECRET"), "internal notes leaked");
      for (const r of ["/calendar", "/forms", "/conversations"]) {
        const raw = await (await cctx.request.get(`${BASE}${r}`)).text(); expect(!raw.includes(`Creta test drive ${RUN}`) && !raw.includes(`QA form`), `${r} HTML leaked staff data`);
        await cp.goto(`${BASE}${r}`); await cp.waitForLoadState("networkidle"); await cp.waitForTimeout(500); expect(new URL(cp.url()).pathname.startsWith("/portal"), `client reached ${r}`); }
      await cctx.close(); return "shown; notes hidden; staff pages blocked";
    });

    let token;
    await step("build a lead form (custom dropdown + city) in the UI", async () => {
      await p.goto(`${BASE}/forms`); await p.getByRole("button", { name: "New form" }).click();
      const dlg = p.locator("dialog[open]");
      await dlg.locator("select[name=clientId]").selectOption(client.id); await dlg.locator("input[name=name]").fill(`QA form ${RUN}`);
      await dlg.locator("input[name=headline]").fill("Book your test drive"); await dlg.locator("input[name=thankYou]").fill(`Thanks ${RUN}!`);
      await dlg.locator("input[name=askWhatsappConsent]").check();
      await dlg.getByRole("button", { name: "+ City" }).click(); await dlg.getByRole("button", { name: "Question" }).click();
      const q = dlg.locator("input[aria-label=Question]").last(); await q.fill("Car model"); await q.blur();
      await dlg.locator("select[aria-label=Type]").last().selectOption("select");
      const opt = dlg.locator("input[aria-label=Options]"); await opt.fill("Creta, Venue"); await opt.blur();
      await dlg.getByRole("button", { name: "Create form" }).click(); await p.locator("dialog[open]").waitFor({ state: "detached", timeout: 15000 });
      [{ token }] = await sql`select token from agency.lead_forms where name = ${"QA form " + RUN}`;
      const [f] = await sql`select fields from agency.lead_forms where token = ${token}`;
      expect(f.fields.some((x) => x.key === "car_model" && x.type === "select" && x.options.length === 2), "custom dropdown not saved: " + JSON.stringify(f.fields));
      return `/f/${token.slice(0, 6)}…`;
    });
    await step("public form: anonymous, mobile, bot-speed blocked, real submit creates a lead", async () => {
      const m = await b.newContext({ ...devices["iPhone 13"] }); const fp = await m.newPage(); fp.on("pageerror", (e) => errors.push(e.message));
      const res = await fp.goto(`${BASE}/f/${token}`); expect(res.status() === 200, `status ${res.status()}`);
      expect(await fp.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, "mobile overflow");
      await fp.fill("#f_name", "Ravi Kumar"); await fp.fill("#f_phone", "98765 12345"); await fp.fill("#f_city", "Jammu"); await fp.selectOption("#f_car_model", "Creta");
      await fp.check("input[name=whatsapp_consent]");
      await fp.getByRole("button", { name: "Submit" }).click();
      const fast = await fp.locator("form [role=alert]").innerText({ timeout: 10000 }).catch(() => "");
      if (fast) expect(/moment/.test(fast), fast);
      await fp.waitForTimeout(2600); if (fast) await fp.getByRole("button", { name: "Submit" }).click();
      await fp.locator("form [role=status], main [role=status]").first().waitFor({ timeout: 15000 }).catch(async () => { throw new Error("no thank-you; fast=" + JSON.stringify(fast) + " page: " + (await fp.locator("main").innerText()).slice(0, 300).replace(/\n/g, " | ")); });
      expect((await fp.locator("main [role=status]").first().innerText()).includes(`Thanks ${RUN}`), "thank-you text");
      const [l] = await sql`select id, source, city, whatsapp_opt_in, whatsapp_opt_in_source from agency.leads where client_id = ${client.id} and phone like '%9876512345'`;
      expect(l && l.city === "Jammu" && l.whatsapp_opt_in && /lead form/i.test(l.whatsapp_opt_in_source), "lead/consent not stored");
      const [act] = await sql`select body from agency.activities where lead_id = ${l.id} and body like 'Lead received via form%'`;
      expect(act && act.body.includes("Car model: Creta"), "form answer missing from timeline");
      await m.close(); return `lead created${fast ? "; instant submit blocked first" : ""}`;
    });
    await step("duplicate submission → no new lead; honeypot → nothing stored; counters", async () => {
      const c2 = await b.newContext(); const fp = await c2.newPage(); await fp.goto(`${BASE}/f/${token}`); await fp.waitForTimeout(2700);
      await fp.fill("#f_name", "Ravi K"); await fp.fill("#f_phone", "+91 9876512345"); await fp.selectOption("#f_car_model", "Venue");
      await fp.getByRole("button", { name: "Submit" }).click(); await fp.locator("[role=status]").waitFor({ timeout: 15000 });
      const [n] = await sql`select count(*)::int n from agency.leads where client_id = ${client.id} and phone like '%9876512345'`; expect(n.n === 1, `leads ${n.n}`);
      const fp2 = await c2.newPage(); await fp2.goto(`${BASE}/f/${token}`); await fp2.waitForTimeout(2700);
      await fp2.fill("#f_name", "Bot"); await fp2.fill("#f_phone", "9000000001"); await fp2.selectOption("#f_car_model", "Venue");
      await fp2.evaluate(() => { document.querySelector("input[name=company_website]").value = "http://spam.example"; });
      await fp2.getByRole("button", { name: "Submit" }).click(); await fp2.locator("[role=status]").waitFor({ timeout: 15000 });
      const [bot] = await sql`select count(*)::int n from agency.leads where phone like '%9000000001'`; expect(bot.n === 0, "honeypot lead stored");
      const [f] = await sql`select submissions from agency.lead_forms where token = ${token}`; expect(f.submissions === 2, `submissions ${f.submissions}`);
      await c2.close(); return "1 lead, 2 counted submissions, bot ignored";
    });
    await step("framing: form pages embeddable on HTTPS sites; app pages never framed", async () => {
      const f = await fetch(`${BASE}/f/${token}`); const csp = f.headers.get("content-security-policy") ?? "";
      expect(/frame-ancestors 'self' https:/.test(csp) && !f.headers.get("x-frame-options"), "form page framing headers");
      const l = await fetch(`${BASE}/login`); expect(l.headers.get("x-frame-options") === "DENY" && /frame-ancestors 'none'/.test(l.headers.get("content-security-policy") ?? ""), "login framing headers");
      return "ok";
    });
    await step("turned-off form → 404; bad token → 404", async () => {
      await sql`update agency.lead_forms set active = false where token = ${token}`;
      expect((await fetch(`${BASE}/f/${token}`)).status === 404, "inactive form served"); expect((await fetch(`${BASE}/f/zzz`)).status === 404, "bad token");
      return "ok";
    });
    await step("no page errors", async () => { expect(errors.length === 0, errors.slice(0, 2).join(" | ")); });
  } finally {
    await b.close();
    const users = await sql`select id from agency.profiles where email like ${"%" + RUN + "%"}`;
    await sql.begin(async (tx) => {
      await tx`delete from agency.sessions where user_id = any(${users.map((u) => u.id)})`;
      await tx`delete from agency.clients where id = ${client.id}`;
      await tx`delete from agency.credentials where user_id = any(${users.map((u) => u.id)})`;
      await tx`delete from agency.profiles where id = any(${users.map((u) => u.id)})`;
      await tx`delete from auth.users where id = any(${users.map((u) => u.id)})`;
    });
    await sql.end();
    console.log(`\n${R.filter((r) => r.ok).length}/${R.length} passed (test data removed)`);
    process.exitCode = R.every((r) => r.ok) ? 0 : 1;
  }
})();
