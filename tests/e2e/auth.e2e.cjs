/* Phase 4 end-to-end test: first Super Admin setup, five roles, sessions, password flows, route protection,
   integration on/off. Runs against a workspace with NO owner yet (setup must be open).
   Usage: BASE_URL=… SETUP_TOKEN=… [DATABASE_URL=…] node tests/e2e/auth.e2e.cjs
   Existing-owner mode (setup already locked, e.g. live staging): BASE_URL=… OWNER_EMAIL=… OWNER_PASSWORD=… node …
   (a test Super Admin in an isolated test workspace; the setup-creation steps are then reported as SKIPPED).
   Without DATABASE_URL the two steps that need direct database access (session expiry, setup-race check) are
   reported as SKIPPED, never as passed. */
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const pg = require("postgres");
const postgres = pg.default ?? pg;

const BASE = process.env.BASE_URL || "http://localhost:3000";
const SETUP_TOKEN = process.env.SETUP_TOKEN;
const SHOTS = path.resolve(__dirname, "../../docs/screenshots");
const OUT = process.env.RESULTS_FILE || path.resolve(__dirname, "../../docs/e2e-auth-results.json");
const sql = process.env.DATABASE_URL ? postgres(process.env.DATABASE_URL, { onnotice: () => {}, prepare: false }) : null;
const RUN = Date.now().toString(36).slice(-5);
const results = [];

async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); console.log(`PASS  ${name}`); }
  catch (e) { results.push({ name, ok: false, ms: Date.now() - t, error: e.message }); console.log(`FAIL  ${name}\n      ${e.message.split("\n")[0]}`); throw e; }
}
function skip(name, why) { results.push({ name, ok: true, skipped: true, reason: why }); console.log(`SKIP  ${name} (${why})`); }
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const dialog = (p) => p.locator("dialog[open]");
async function shot(page, name) { await page.waitForLoadState("networkidle"); await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); }
async function login(page, email, password, portal = "admin") {
  await page.goto(`${BASE}/login/${portal}`); await page.fill("input[name=email]", email); await page.fill("input[name=password]", password);
  await page.click("button[type=submit]"); await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
}
async function firstLogin(page, email, temp, portal = "admin") {
  await login(page, email, temp, portal); await page.waitForURL(/\/change-password/, { timeout: 10000 });
  await page.fill("input[name=current]", temp); await page.fill("input[name=next]", `${temp}-own`); await page.fill("input[name=confirm]", `${temp}-own`);
  await page.click("button[type=submit]"); await page.waitForURL((u) => !u.pathname.startsWith("/change-password"), { timeout: 15000 });
}
const PRIVATE = ["/dashboard", "/clients", "/leads", "/tasks", "/ai", "/ai/agents", "/voice", "/marketing", "/content", "/automations", "/automations/new",
  "/reports", "/billing", "/integrations", "/settings", "/settings?tab=system", "/portal", "/portal/billing", "/portal/content", "/change-password"];

(async () => {
  const EXISTING = Boolean(process.env.OWNER_EMAIL && process.env.OWNER_PASSWORD);
  expect(EXISTING || (SETUP_TOKEN && SETUP_TOKEN.length >= 24), "Set SETUP_TOKEN (fresh workspace) or OWNER_EMAIL + OWNER_PASSWORD (existing test owner)");
  // Behind an egress proxy (cloud test runner), route browser + API calls through it for remote targets.
  const remote = !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(BASE);
  const browser = await chromium.launch(remote && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const owner = EXISTING ? { email: process.env.OWNER_EMAIL, pw: process.env.OWNER_PASSWORD } : { email: `superadmin.${RUN}@scapemedia.test`, pw: `Owner-${RUN}-pass-2026` };
  const admin = { email: `admin.${RUN}@scapemedia.test`, pw: `Admin-${RUN}-temp-01` };
  const member = { email: `member.${RUN}@scapemedia.test`, pw: `Member-${RUN}-temp-1` };
  const cAdmin = { email: `cadmin.${RUN}@client.test`, pw: `CAdmin-${RUN}-temp-1` };
  const cMember = { email: `cmember.${RUN}@client.test`, pw: `CMember-${RUN}-temp1` };
  let clientId;
  try {
    await step("unauthenticated: every private route redirects to sign-in; private APIs return 401", async () => {
      for (const r of PRIVATE) {
        await page.goto(`${BASE}${r}`); await page.waitForURL(/\/login/, { timeout: 10000 });
      }
      for (const api of ["/api/leads/export"]) { const res = await fetch(`${BASE}${api}`); expect(res.status === 401, `${api} → ${res.status}`); }
      const fake = await fetch(`${BASE}/dashboard`, { headers: { cookie: "sm_sid=forged-session-token" }, redirect: "manual" });
      expect([302, 303, 307].includes(fake.status) || (await fake.text()).includes("Sign in"), "a forged session cookie must not open the app");
    });

    await step("login screen offers exactly ADMIN LOGIN and CLIENT LOGIN, each opening its own sign-in", async () => {
      await page.goto(`${BASE}/login`);
      const links = page.locator("nav[aria-label='Sign in'] a");
      expect(await links.count() === 2, "exactly two login options");
      expect(JSON.stringify(await links.allInnerTexts()) === JSON.stringify(["ADMIN LOGIN", "CLIENT LOGIN"]), `labels: ${await links.allInnerTexts()}`);
      expect(await page.locator("main section:last-child p").count() === 0, "no explanatory text next to the options");
      await shot(page, "39-login-choice");
      for (const [label, path] of [["ADMIN LOGIN", "/login/admin"], ["CLIENT LOGIN", "/login/client"]]) {
        await page.goto(`${BASE}/login`); await page.getByRole("link", { name: label }).click(); await page.waitForURL((u) => u.pathname === path);
        await page.getByRole("heading", { name: label }).waitFor(); await page.locator("input[name=password]").waitFor();
      }
    });

    await step("unauthenticated deep links open the matching login", async () => {
      for (const [r, path] of [["/leads", "/login/admin"], ["/settings", "/login/admin"], ["/portal", "/login/client"], ["/portal/billing", "/login/client"]]) {
        await page.goto(`${BASE}${r}`); await page.waitForURL((u) => u.pathname === path, { timeout: 10000 });
      }
    });

    if (EXISTING) {
      for (const n of ["admin sign-in offers setup while no Super Admin exists, and has forgot-password", "setup rejects a wrong key",
        "first Super Admin is created with the setup key and lands on the dashboard"]) skip(n, "one-time setup is already completed and locked here; it is never reopened");
      await step("existing Super Admin signs in through ADMIN LOGIN and lands on the dashboard", async () => {
        await login(page, owner.email, owner.pw, "admin"); await page.waitForURL(/\/dashboard/, { timeout: 20000 });
        await page.goto(`${BASE}/login/admin`); await page.waitForURL(/\/dashboard/); // signed-in users are not shown a login form
        await shot(page, "42-owner-dashboard");
      });
    } else {
    await step("admin sign-in offers setup while no Super Admin exists, and has forgot-password", async () => {
      await page.goto(`${BASE}/login/admin`);
      await page.getByRole("link", { name: "Create the Super Admin" }).waitFor();
      await page.getByRole("link", { name: "Forgot password?" }).waitFor();
      await shot(page, "40-login");
    });

      await step("setup rejects a wrong key", async () => {
      await page.goto(`${BASE}/setup`); await shot(page, "41-owner-setup");
      await page.fill("input[name=setupToken]", "x".repeat(32)); await page.fill("input[name=fullName]", "Wrong Key");
      await page.fill("input[name=email]", `wrong.${RUN}@scapemedia.test`); await page.fill("input[name=password]", owner.pw); await page.fill("input[name=confirm]", owner.pw);
      await page.click("button[type=submit]"); await page.getByText("Setup key is not valid").waitFor();
    });

      await step("first Super Admin is created with the setup key and lands on the dashboard", async () => {
      await page.goto(`${BASE}/setup`);
      await page.fill("input[name=setupToken]", SETUP_TOKEN); await page.fill("input[name=agencyName]", `ScapeMedia (test ${RUN})`); await page.fill("input[name=fullName]", "Test Super Admin");
      await page.fill("input[name=email]", owner.email); await page.fill("input[name=password]", owner.pw); await page.fill("input[name=confirm]", owner.pw);
      await page.click("button[type=submit]"); await page.waitForURL(/\/dashboard/, { timeout: 20000 });
      await shot(page, "42-owner-dashboard");
    });

    }

    await step("workspace isolation: only this workspace's people are visible", async () => {
      await page.goto(`${BASE}/settings`); await page.locator("table.tbl").waitFor();
      const emails = (await page.locator("table.tbl tbody tr td:nth-child(2)").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      expect(emails.length >= 1 && emails.every((e) => /\.(test|invalid)$/.test(e)), `unexpected people visible: ${emails.filter((e) => !/\.(test|invalid)$/.test(e)).length}`);
    });

    await step("setup is locked after the first owner (page and server)", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await p.goto(`${BASE}/setup`); await p.getByText("Setup complete").waitFor();
      expect(await p.locator("input[name=setupToken]").count() === 0, "setup form must not render once locked");
      await p.goto(`${BASE}/login/admin`); expect(await p.getByRole("link", { name: "Create the Super Admin" }).count() === 0, "login must stop offering setup");
      await c.close();
    });

    if (sql) await step("a second owner cannot be created even directly in the database", async () => {
      const [a] = await sql`select agency_id from agency.profiles where role = 'owner' and email = ${owner.email}`;
      let blocked = false;
      try { await sql.begin(async (tx) => {
        const [u] = await tx`select agency.create_login_user(${`dup.${RUN}@t.invalid`}) as id`;
        await tx`insert into agency.profiles (id, agency_id, role) values (${u.id}, ${a.agency_id}, 'owner')`;
      }); } catch (e) { blocked = e.code === "23505"; if (!blocked) throw new Error(`expected unique violation, got ${e.code}: ${e.message}`); } // rolled back either way
      expect(blocked, "unique owner index must reject a second owner");
    }); else skip("a second owner cannot be created even directly in the database", "no DATABASE_URL for the test runner");

    await step("wrong password is rejected with a generic message; repeated attempts are rate-limited", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await p.goto(`${BASE}/login/admin`); await p.fill("input[name=email]", owner.email); await p.fill("input[name=password]", "definitely-wrong-1");
      await p.click("button[type=submit]"); await p.getByText("Wrong email or password").waitFor();
      await c.close();
      // Brute force from "rotating addresses": every attempt sends a different spoofed X-Forwarded-For. Must still be limited.
      const ghost = `nobody.${RUN}@scapemedia.test`; let limited = false, tries = 0;
      for (let i = 0; i < 25 && !limited; i++, tries++) {
        const ci = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${i + 1}` } }); const pi = await ci.newPage();
        await pi.goto(`${BASE}/login/admin`); await pi.fill("input[name=email]", ghost); await pi.fill("input[name=password]", `wrong-pass-${i}`);
        await pi.click("button[type=submit]"); await pi.locator("form [role=alert]").waitFor();
        limited = (await pi.getByText("Too many attempts").count()) > 0;
        await ci.close();
      }
      expect(limited, `brute-force attempts with rotating X-Forwarded-For must be rate-limited (no limit after ${tries} tries)`);
    });

    await step("session cookie is HttpOnly, SameSite=Lax and replaced at sign-in (no fixation)", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await c.addCookies([{ name: "sm_sid", value: "planted-by-attacker", url: BASE }]);
      await login(p, owner.email, owner.pw);
      const ck = (await c.cookies()).find((x) => x.name === "sm_sid");
      expect(ck && ck.value !== "planted-by-attacker", "session id must be newly issued");
      expect(ck.httpOnly && ck.sameSite === "Lax", `cookie flags: ${JSON.stringify({ httpOnly: ck.httpOnly, sameSite: ck.sameSite, secure: ck.secure })}`);
      if (BASE.startsWith("https://")) expect(ck.secure, "cookie must be Secure over HTTPS");
      await c.close();
    });

    await step("Super Admin adds an Agency Admin; first sign-in forces a new password", async () => {
      await page.goto(`${BASE}/settings`); await page.getByRole("button", { name: "Add team login" }).click();
      const d = dialog(page);
      await d.locator("input[name=fullName]").fill(`Agency Admin ${RUN}`); await d.locator("input[name=email]").fill(admin.email);
      await d.locator("select[name=role]").selectOption("admin"); await d.locator("input[name=password]").fill(admin.pw);
      await d.getByRole("button", { name: "Add login" }).click(); await d.getByText("Login added").waitFor(); await d.getByRole("button", { name: "Close" }).click();
      const c = await browser.newContext(); const p = await c.newPage();
      await login(p, admin.email, admin.pw); await p.waitForURL(/\/change-password/);
      await shot(p, "43-forced-password-change");
      await p.goto(`${BASE}/leads`); await p.waitForURL(/\/change-password/); // cannot skip
      const exp = await p.request.get(`${BASE}/api/leads/export`); expect(exp.status() === 403, `export before password change must be 403, got ${exp.status()}`);
      await p.fill("input[name=current]", admin.pw); await p.fill("input[name=next]", `${admin.pw}-own`); await p.fill("input[name=confirm]", `${admin.pw}-own`);
      await p.click("button[type=submit]"); await p.waitForURL(/\/dashboard/);
      await c.close();
    });

    await step("Agency Admin: manages team and sees audit log, but not Super Admin areas", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await login(p, admin.email, `${admin.pw}-own`);
      await p.goto(`${BASE}/settings`); await p.getByRole("link", { name: "Audit log" }).waitFor();
      expect(await p.getByRole("link", { name: "System" }).count() === 0, "admin must not see System tab");
      await p.getByRole("button", { name: "Add team login" }).click();
      const d = dialog(p);
      expect(await d.locator("select[name=role] option[value=admin]").count() === 0, "admin cannot create other admins");
      await d.locator("input[name=fullName]").fill(`Team Member ${RUN}`); await d.locator("input[name=email]").fill(member.email); await d.locator("input[name=password]").fill(member.pw);
      await d.getByRole("button", { name: "Add login" }).click(); await d.getByText("Login added").waitFor(); await d.getByRole("button", { name: "Close" }).click();
      await p.goto(`${BASE}/ai/agents`); await p.waitForURL(/\/dashboard\?error=/); // Super Admin only
      await p.goto(`${BASE}/integrations`); expect(await p.getByRole("button", { name: "Test connection" }).count() === 0, "admin cannot run integration tests");
      await c.close();
    });

    await step("Agency Team Member: client work only, no team management or audit log", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await firstLogin(p, member.email, member.pw);
      await p.goto(`${BASE}/settings`);
      expect(await p.getByRole("button", { name: "Add team login" }).count() === 0, "member cannot add logins");
      expect(await p.getByRole("link", { name: "Audit log" }).count() === 0, "member cannot see audit log");
      await p.goto(`${BASE}/leads`); await p.getByRole("heading", { name: /Leads/ }).first().waitFor();
      await c.close();
    });

    await step("Super Admin creates a client with a Client Admin and a Client Team Member", async () => {
      await page.goto(`${BASE}/clients?new=1`);
      const d = dialog(page);
      await d.locator("input[name=name]").fill(`Roles Test Motors (test ${RUN})`); await d.locator("input[name=industry]").fill("Car dealership"); await d.locator("input[name=city]").fill("Jammu");
      await d.getByRole("button", { name: "Create workspace" }).click(); await page.waitForURL(/\/clients\/[0-9a-f-]{36}/);
      clientId = page.url().split("/clients/")[1].split(/[?#]/)[0];
      for (const [who, role] of [[cAdmin, "admin"], [cMember, "member"]]) {
        await page.goto(`${BASE}/clients/${clientId}?tab=settings`); await page.getByRole("button", { name: "Add client login" }).click();
        const m = dialog(page);
        await m.locator("input[name=fullName]").fill(`Client ${role} ${RUN}`); await m.locator("input[name=email]").fill(who.email);
        await m.locator("select[name=clientRole]").selectOption(role); await m.locator("input[name=password]").fill(who.pw);
        await m.getByRole("button", { name: "Create login" }).click(); await m.getByText("Client login created").waitFor(); await m.getByRole("button", { name: "Close" }).click();
      }
      await page.getByText("Client Team Member").first().waitFor();
    });

    await step("Client Team Member: own portal, read-only, no billing; staff pages blocked", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await firstLogin(p, cMember.email, cMember.pw, "client"); await p.waitForURL(/\/portal/);
      expect(await p.getByRole("link", { name: "Billing" }).count() === 0, "client member must not see Billing");
      await p.goto(`${BASE}/portal/billing`); await p.waitForURL((u) => u.pathname === "/portal");
      for (const r of ["/dashboard", "/leads", "/integrations", "/billing", "/settings?tab=audit"]) {
        await p.goto(`${BASE}${r}`);
        if (r.startsWith("/settings")) { expect(await p.getByRole("link", { name: "Audit log" }).count() === 0, "client must not see the audit log"); continue; }
        await p.waitForURL((u) => u.pathname.startsWith("/portal"), { timeout: 10000 });
      }
      await c.close();
    });

    await step("Client Admin: own portal with billing", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await firstLogin(p, cAdmin.email, cAdmin.pw, "client"); await p.waitForURL(/\/portal/);
      await p.getByRole("link", { name: "Billing" }).waitFor();
      await p.goto(`${BASE}/portal/billing`); await p.getByRole("heading", { name: "Billing" }).waitFor();
      await c.close();
    });

    await step("wrong portal is rejected server-side: client at ADMIN LOGIN, admin at CLIENT LOGIN", async () => {
      for (const [who, pw, portal] of [[cAdmin.email, `${cAdmin.pw}-own`, "admin"], [owner.email, owner.pw, "client"]]) {
        const c = await browser.newContext(); const p = await c.newPage();
        await p.goto(`${BASE}/login/${portal}`); await p.fill("input[name=email]", who); await p.fill("input[name=password]", pw);
        await p.click("button[type=submit]"); await p.getByText("Wrong email or password").waitFor();
        expect(!(await c.cookies()).some((k) => k.name === "sm_sid"), `no session may be issued for ${portal} portal`);
        await c.close();
      }
      // a client session never renders staff pages, even by direct URL; an admin session never renders the client portal
      const c = await browser.newContext(); const p = await c.newPage();
      await login(p, cAdmin.email, `${cAdmin.pw}-own`, "client");
      for (const r of ["/dashboard", "/clients", "/settings?tab=team", "/integrations", "/billing"]) { await p.goto(`${BASE}${r}`); await p.waitForURL((u) => u.pathname.startsWith("/portal") || r.startsWith("/settings"), { timeout: 10000 }); }
      expect(await p.getByRole("button", { name: "Add team login" }).count() === 0, "client never sees team management");
      await c.close();
      const a = await browser.newContext(); const pa = await a.newPage();
      await login(pa, owner.email, owner.pw, "admin");
      await pa.goto(`${BASE}/portal`); await pa.waitForURL((u) => u.pathname.startsWith("/dashboard"), { timeout: 10000 });
      await a.close();
    });

    if (sql) await step("a session is valid only for the portal it was created through", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await login(p, owner.email, owner.pw, "admin");
      const token = (await c.cookies()).find((k) => k.name === "sm_sid").value;
      const hash = require("node:crypto").createHash("sha256").update(token).digest("hex");
      const [r] = await sql`update agency.sessions set portal = 'client' where token_hash = ${hash} returning 1 as ok`;
      expect(r?.ok === 1, "session row found");
      await p.goto(`${BASE}/dashboard`); await p.waitForURL(/\/login/, { timeout: 10000 });
      await c.close();
    }); else skip("a session is valid only for the portal it was created through", "no DATABASE_URL for the test runner");

    await step("admin password reset signs the user out and forces a new password", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await login(p, member.email, `${member.pw}-own`);
      await page.goto(`${BASE}/settings`);
      const row = page.locator("tr", { hasText: member.email });
      await row.getByRole("button", { name: "Reset password" }).click();
      const d = dialog(page); const temp = `Reset-${RUN}-temp-99`;
      await d.locator("input[name=password]").fill(temp); await d.getByRole("button", { name: "Set temporary password" }).click();
      await d.getByText("Temporary password set").waitFor(); await d.getByRole("button", { name: "Close" }).click();
      await p.goto(`${BASE}/dashboard`); await p.waitForURL(/\/login/); // old session revoked
      await firstLogin(p, member.email, temp);
      await c.close();
    });

    await step("sign out everywhere ends every session of the user", async () => {
      const a = await browser.newContext(), b = await browser.newContext();
      const pa = await a.newPage(), pb = await b.newPage();
      await login(pa, admin.email, `${admin.pw}-own`); await login(pb, admin.email, `${admin.pw}-own`);
      await pa.goto(`${BASE}/settings?tab=account`); await pa.getByRole("button", { name: "Sign out everywhere" }).click(); await pa.waitForURL(/\/login/);
      await pb.goto(`${BASE}/dashboard`); await pb.waitForURL(/\/login/);
      await a.close(); await b.close();
    });

    if (sql) await step("expired sessions are rejected", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await login(p, admin.email, `${admin.pw}-own`);
      await sql`update agency.sessions s set expires_at = now() - interval '1 minute' from auth.users u where u.id = s.user_id and u.email = ${admin.email}`;
      await p.goto(`${BASE}/dashboard`); await p.waitForURL(/\/login/);
      await c.close();
    }); else skip("expired sessions are rejected", "no DATABASE_URL for the test runner");

    await step("forgot password: honest when email is not configured; reset page rejects a bad token", async () => {
      const c = await browser.newContext(); const p = await c.newPage();
      await p.goto(`${BASE}/forgot-password`);
      const noEmail = await p.getByText("Email reset isn't set up").count();
      if (!noEmail) await p.locator("input[name=email]").waitFor();
      await shot(p, "44-forgot-password");
      await p.goto(`${BASE}/reset-password?token=not-a-real-token-123`);
      await p.fill("input[name=next]", "Some-new-pass-2026"); await p.fill("input[name=confirm]", "Some-new-pass-2026");
      await p.click("button[type=submit]"); await p.getByText("invalid or has expired").waitFor();
      await c.close();
    });

    await step("integrations: Super Admin switches a tool off and on; status is honest", async () => {
      await page.goto(`${BASE}/integrations`);
      const card = page.locator("[data-integration=whatsapp]");
      await card.getByRole("button", { name: "Disconnect" }).click();
      await page.locator("[data-integration=whatsapp][data-status=disabled]").waitFor();
      await shot(page, "45-integrations-control-center");
      await page.locator("[data-integration=whatsapp]").getByRole("button", { name: "Reconnect" }).click();
      await page.locator("[data-integration=whatsapp]:not([data-status=disabled])").waitFor();
      expect(await page.locator("[data-status=connected]").count() === 0 || process.env.EXPECT_CONNECTED === "1", "nothing may be Connected without a passed live test");
    });

    await step("logout, then sign in again", async () => {
      await page.goto(`${BASE}/dashboard`);
      await page.getByRole("button", { name: "Account menu" }).click();
      await page.getByText("Super Admin").first().waitFor();
      await page.getByRole("button", { name: "Sign out" }).click(); await page.waitForURL(/\/login/);
      await page.goto(`${BASE}/dashboard`); await page.waitForURL(/\/login/);
      await login(page, owner.email, owner.pw); await page.waitForURL(/\/dashboard/);
    });

    await step("mobile: sign-in, dashboard and leads fit a phone screen", async () => {
      const m = await browser.newContext({ ...devices["iPhone 13"] }); const p = await m.newPage();
      await p.goto(`${BASE}/login`); await shot(p, "46-mobile-login");
      for (const r of ["/login/admin", "/login/client"]) {
        await p.goto(`${BASE}${r}`); await p.waitForLoadState("networkidle");
        const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(over <= 1, `${r} overflows horizontally by ${over}px`);
      }
      await shot(p, "48-mobile-client-login");
      await login(p, owner.email, owner.pw); await p.goto(`${BASE}/dashboard`); await shot(p, "47-mobile-dashboard");
      for (const r of ["/login", "/dashboard", "/leads", "/settings"]) {
        await p.goto(`${BASE}${r}`); await p.waitForLoadState("networkidle");
        const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(over <= 1, `${r} overflows horizontally by ${over}px`);
      }
      await m.close();
    });

    await step("no uncaught page errors or CSP violations", async () => expect(errors.length === 0, errors.join(" | ")));
  } catch { /* reported */ } finally {
    await browser.close(); if (sql) await sql.end();
    const failed = results.filter((r) => !r.ok);
    fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), base: BASE, run: RUN, results }, null, 2));
    console.log(`\n${results.length - failed.length}/${results.length} steps passed (${results.filter((r) => r.skipped).length} skipped)`);
    process.exit(failed.length ? 1 : 0);
  }
})();
