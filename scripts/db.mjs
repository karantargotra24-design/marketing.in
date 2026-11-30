// Database helper: `node scripts/db.mjs migrate` applies supabase/migrations/*.sql in order (tracked),
// `node scripts/db.mjs local-shim` installs the local-only Supabase shim (never on Supabase),
// `node scripts/db.mjs bootstrap --email you@x.com --password '...' --name "Karan" --agency ScapeMedia`
// creates the first agency + owner login. Reads DATABASE_URL from the environment or .env.local.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import postgres from "postgres";

function loadEnv() {
  for (const f of [".env.local", ".env"]) {
    if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadEnv();
const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is not set"); process.exit(1); }
const sql = postgres(url, { prepare: false, onnotice: () => {} });
const [cmd, ...rest] = process.argv.slice(2);
const arg = (k) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : undefined; };

async function migrate() {
  await sql`create table if not exists public.scapeos_migrations (name text primary key, applied_at timestamptz default now())`;
  // Supabase exposes "public" through its Data API: lock the tracking table down (RLS on, no grants to API roles).
  await sql`alter table public.scapeos_migrations enable row level security`;
  await sql.unsafe(`do $$ begin
    if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on public.scapeos_migrations from anon; end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on public.scapeos_migrations from authenticated; end if;
  end $$`);
  const dir = "supabase/migrations";
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const done = new Set((await sql`select name from public.scapeos_migrations`).map((r) => r.name));
  // Phase 1 may already have been applied to Supabase by hand / CLI: detect it instead of re-running it.
  const [p1] = await sql`select to_regclass('agency.agencies') is not null as exists`;
  if (p1.exists && !done.has("20261023000001_agency_phase1.sql")) {
    await sql`insert into public.scapeos_migrations (name) values ('20261023000001_agency_phase1.sql') on conflict do nothing`;
    done.add("20261023000001_agency_phase1.sql");
    console.log("found existing Phase 1 schema, marked as applied");
  }
  for (const f of files) {
    if (done.has(f)) { console.log(`skip  ${f}`); continue; }
    await sql.begin(async (tx) => {
      await tx.unsafe(fs.readFileSync(path.join(dir, f), "utf8"));
      await tx`insert into public.scapeos_migrations (name) values (${f})`;
    });
    console.log(`apply ${f}`);
  }
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString("base64")}$${key.toString("base64")}`;
}

async function bootstrap() {
  const email = arg("email")?.toLowerCase(), password = arg("password");
  const name = arg("name") ?? "", agencyName = arg("agency") ?? "ScapeMedia";
  if (!email || !password || password.length < 10) throw new Error("Need --email and --password (10+ characters)");
  await sql.begin(async (tx) => {
    let [agency] = await tx`select id from agency.agencies where name = ${agencyName} limit 1`;
    if (!agency) [agency] = await tx`insert into agency.agencies (name, brand_name) values (${agencyName}, ${agencyName}) returning id`;
    let [user] = await tx`select id from auth.users where email = ${email}`;
    if (!user) [user] = await tx`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id`;
    await tx`insert into agency.credentials (user_id, password_hash) values (${user.id}, ${hashPassword(password)})
             on conflict (user_id) do update set password_hash = excluded.password_hash, updated_at = now()`;
    await tx`insert into agency.profiles (id, agency_id, full_name, role, email) values (${user.id}, ${agency.id}, ${name}, 'owner', ${email})
             on conflict (id) do update set role = 'owner', email = excluded.email`;
    console.log(`Owner ${email} linked to agency "${agencyName}". Default AI agents are created on first sign-in.`);
  });
}

try {
  if (cmd === "migrate") await migrate();
  else if (cmd === "local-shim") {
    if (/supabase\.(co|com)/.test(url)) throw new Error("Refusing: the shim is for local Postgres only");
    await sql.unsafe(fs.readFileSync("supabase/local/00_supabase_shim.sql", "utf8"));
    console.log("local shim installed");
  } else if (cmd === "bootstrap") await bootstrap();
  else if (cmd === "rls-test") {
    for (const f of fs.readdirSync("supabase/tests").filter((f) => f.endsWith(".sql")).sort()) {
      try { await sql.unsafe(fs.readFileSync(path.join("supabase/tests", f), "utf8")); console.log(`${f}: no result raised (unexpected)`); process.exitCode = 1; }
      catch (e) { const ok = /RLS_TEST_PASSED/.test(e.message); console.log(`${f}: ${e.message}`); if (!ok) process.exitCode = 1; }
    }
  } else console.log("usage: node scripts/db.mjs migrate | local-shim | bootstrap --email --password [--name] [--agency] | rls-test");
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { await sql.end(); }
