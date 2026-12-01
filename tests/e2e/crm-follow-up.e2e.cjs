// Run against an isolated local app and its migrated PostgreSQL test database.
// CRM_TEST_DATABASE_URL supplies the fixture writer connection. BASE_URL defaults to the local app.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const test = require("node:test");
const { chromium } = require("playwright");
const pg = require("postgres");
const postgres = pg.default ?? pg;
const { hashPassword } = require("../../src/lib/password.ts");
const { parseCsv } = require("../../src/services/csv.ts");

const base = new URL(process.env.BASE_URL ?? "http://localhost:3000");
const localHost = ({ hostname }) => ["localhost", "127.0.0.1", "[::1]"].includes(hostname);

async function seed(sql) {
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(24).toString("hex");
  const ownerEmail = `crm-owner-${suffix}@scapemedia.test`;
  const clientEmail = `crm-client-${suffix}@scapemedia.test`;
  const passwordHash = hashPassword(password);

  return sql.begin(async (tx) => {
    const [agency] = await tx`insert into agency.agencies (name) values (${`CRM follow-up test ${suffix}`}) returning id`;
    const [otherAgency] = await tx`insert into agency.agencies (name) values (${`CRM isolation test ${suffix}`}) returning id`;
    const [client] = await tx`insert into agency.clients (agency_id, name) values (${agency.id}, 'Demo Dealership') returning id`;
    const [otherClient] = await tx`insert into agency.clients (agency_id, name) values (${otherAgency.id}, 'Other Workspace') returning id`;
    const [owner] = await tx`select agency.create_login_user(${ownerEmail}) as id`;
    const [portalUser] = await tx`select agency.create_login_user(${clientEmail}) as id`;
    await tx`insert into agency.profiles (id, agency_id, full_name, email, role) values
      (${owner.id}, ${agency.id}, 'Test Owner', ${ownerEmail}, 'owner'),
      (${portalUser.id}, ${agency.id}, 'Test Client', ${clientEmail}, 'client')`;
    await tx`insert into agency.credentials (user_id, password_hash) values (${owner.id}, ${passwordHash}), (${portalUser.id}, ${passwordHash})`;
    await tx`insert into agency.client_users (user_id, client_id, agency_id) values (${portalUser.id}, ${client.id}, ${agency.id})`;

    const [open, won] = await tx`insert into agency.pipeline_stages (agency_id, client_id, key, label, kind, position) values
      (${agency.id}, ${client.id}, 'new', 'New', 'open', 0),
      (${agency.id}, ${client.id}, 'won', 'Won', 'won', 1) returning id`;
    const [otherOpen] = await tx`insert into agency.pipeline_stages (agency_id, client_id, key, label, kind) values
      (${otherAgency.id}, ${otherClient.id}, 'new', 'New', 'open') returning id`;
    const [{ midnight, later }] = await tx`
      with cutoff as (
        select (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata' as midnight
      )
      select midnight, now() + (midnight - now()) / 2 as later from cutoff`;
    const [overdue] = await tx`insert into agency.leads (agency_id, client_id, stage_id, name, next_follow_up_at) values
      (${agency.id}, ${client.id}, ${open.id}, 'Overdue enquiry', now() - interval '1 day'),
      (${agency.id}, ${client.id}, ${open.id}, 'Due later today', ${later}),
      (${agency.id}, ${client.id}, ${open.id}, 'Next IST midnight', ${midnight}),
      (${agency.id}, ${client.id}, ${won.id}, 'Closed enquiry', now() - interval '2 days'),
      (${otherAgency.id}, ${otherClient.id}, ${otherOpen.id}, 'Other workspace enquiry', now() - interval '3 days')
      returning id`;
    return { agency, otherAgency, client, otherClient, owner, portalUser, ownerEmail, clientEmail, password, overdue };
  });
}

async function signIn(page, portal, email, password, destination) {
  await page.goto(new URL(`/login/${portal}`, base).href, { waitUntil: "networkidle" });
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(password);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((url) => url.pathname === destination);
}

async function assertQueue(page, clientId, due, names) {
  const query = new URLSearchParams({ client: clientId, due });
  await page.goto(new URL(`/leads?${query}`, base).href);
  await page.getByRole("heading", { name: "Leads", exact: true }).waitFor();
  const visible = await page.locator("table.tbl tbody tr td:first-child a").allTextContents();
  assert.deepEqual(visible.sort(), [...names].sort(), `${due} rows in lead list`);

  const href = await page.getByRole("link", { name: "Export", exact: true }).getAttribute("href");
  const exportUrl = new URL(href, base);
  assert.equal(exportUrl.searchParams.get("due"), due);
  assert.equal(exportUrl.searchParams.get("client"), clientId);
  const response = await page.request.get(exportUrl.href);
  assert.equal(response.status(), 200);
  assert.match(response.headers()["content-type"], /^text\/csv/);
  const [, ...rows] = parseCsv(await response.text());
  assert.deepEqual(rows.map(([name]) => name).sort(), [...names].sort(), `${due} rows in CSV`);
}

test("CRM follow-up queues and CSV agree through an IST boundary and a stage change", async () => {
  assert.ok(process.env.CRM_TEST_DATABASE_URL, "Set CRM_TEST_DATABASE_URL to an isolated local database");
  const database = new URL(process.env.CRM_TEST_DATABASE_URL);
  assert.ok(localHost(base) && localHost(database), "This fixture-driven check runs on loopback only");
  const sql = postgres(database.href, { prepare: false, onnotice: () => {} });
  let data;
  let browser;
  try {
    data = await seed(sql);
    const exportUrl = new URL(`/api/leads/export?client=${data.client.id}&due=today`, base).href;
    assert.equal((await fetch(exportUrl)).status, 401);
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
    const staffPage = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    await signIn(staffPage, "admin", data.ownerEmail, data.password, "/dashboard");
    await assertQueue(staffPage, data.client.id, "overdue", ["Overdue enquiry"]);
    await assertQueue(staffPage, data.client.id, "today", ["Due later today", "Overdue enquiry"]);
    if (process.env.CRM_TEST_SCREENSHOT) await staffPage.screenshot({ path: process.env.CRM_TEST_SCREENSHOT });

    await staffPage.goto(new URL(`/leads/${data.overdue.id}`, base).href);
    await staffPage.getByRole("button", { name: "Won", exact: true }).click();
    await staffPage.getByText("Moved to Won").first().waitFor();
    await assertQueue(staffPage, data.client.id, "overdue", []);
    await assertQueue(staffPage, data.client.id, "today", ["Due later today"]);
    await assertQueue(staffPage, data.otherClient.id, "today", []);

    const portalPage = await browser.newPage();
    await signIn(portalPage, "client", data.clientEmail, data.password, "/portal");
    assert.equal((await portalPage.request.get(exportUrl)).status(), 403);

    const [audit] = await sql`select count(*)::int as total from agency.audit_logs
      where agency_id = ${data.agency.id} and actor_user_id = ${data.owner.id} and action = 'lead.export'`;
    assert.equal(audit.total, 5);
  } finally {
    try {
      await browser?.close();
      if (data) {
        await sql.begin(async (tx) => {
          await tx`delete from agency.agencies where id in (${data.agency.id}, ${data.otherAgency.id})`;
          await tx`delete from auth.users where id in (${data.owner.id}, ${data.portalUser.id})`;
        });
      }
    } finally {
      await sql.end();
    }
  }
});
