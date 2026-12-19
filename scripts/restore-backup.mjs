#!/usr/bin/env node
/**
 * Restore a workspace backup (Settings → System → Download backup) into a database that already has the same migrations.
 * Usage: DATABASE_URL=<admin/owner connection> node scripts/restore-backup.mjs growth-os-backup-….json.gz [--verify-only]
 * Safety: refuses if the schema version differs, or if the agency already exists in the target (never overwrites data).
 * Everything runs in one transaction: either the whole workspace is restored or nothing is.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import pg from "postgres";

const file = process.argv[2];
const verifyOnly = process.argv.includes("--verify-only");
if (!file || !process.env.DATABASE_URL) { console.error("Usage: DATABASE_URL=… node scripts/restore-backup.mjs <backup.json.gz> [--verify-only]"); process.exit(2); }
const raw = fs.readFileSync(file);
const b = JSON.parse((file.endsWith(".gz") ? zlib.gunzipSync(raw) : raw).toString("utf8"));
if (b.format !== "scapemedia-growth-os-backup" || b.version !== 1) { console.error("Not a Growth OS backup (format/version)"); process.exit(2); }
const sql = pg(process.env.DATABASE_URL, { onnotice: () => {}, prepare: false, max: 1 });

try {
  const have = (await sql`select name from public.scapeos_migrations order by name`).map((r) => r.name);
  const missing = b.migrations.filter((m) => !have.includes(m)), extra = have.filter((m) => !b.migrations.includes(m));
  if (missing.length) throw new Error(`Target database is missing migrations: ${missing.join(", ")}. Run migrations first.`);
  if (extra.length) console.warn(`Note: target has newer migrations (${extra.join(", ")}); restoring an older backup into a newer schema.`);
  if ((await sql`select 1 from agency.agencies where id = ${b.agency_id}`).length) throw new Error("This agency already exists in the target database. Refusing to overwrite.");

  // Insert order: parents before children, from the target's own foreign keys (agency schema).
  const tables = Object.keys(b.tables).filter((t) => t !== "auth_users");
  const fks = await sql`select c.relname as child, p.relname as parent from pg_constraint k
    join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
    join pg_namespace n on n.oid = c.relnamespace where k.contype = 'f' and n.nspname = 'agency' and c.relname <> p.relname`;
  const order = [], seen = new Set(), visiting = new Set();
  const visit = (t) => { if (seen.has(t)) return; if (visiting.has(t)) return; visiting.add(t);
    for (const f of fks) if (f.child === t && tables.includes(f.parent)) visit(f.parent);
    visiting.delete(t); seen.add(t); order.push(t); };
  tables.forEach(visit);

  const result = await sql.begin(async (tx) => {
    const users = b.tables.auth_users ?? [];
    if (users.length) await tx`insert into auth.users (id, email, aud, role)
      select (u->>'id')::uuid, u->>'email', 'authenticated', 'authenticated' from jsonb_array_elements(${tx.json(users)}) u
      on conflict (id) do nothing`;
    const counts = {};
    for (const t of order) {
      const rows = b.tables[t];
      if (rows.length) await tx.unsafe(`insert into agency.${t} overriding system value
        select * from jsonb_populate_recordset(null::agency.${t}, ($1::text)::jsonb)`, [JSON.stringify(rows)]);
      counts[t] = Number((await tx.unsafe(t === "agencies" ? `select count(*) n from agency.agencies where id = $1`
        : t === "credentials" ? `select count(*) n from agency.credentials c join agency.profiles p on p.id = c.user_id where p.agency_id = $1`
        : `select count(*) n from agency.${t} where agency_id = $1`, [b.agency_id]))[0].n);
    }
    // Identity columns: move sequences past restored ids.
    for (const s of await tx`select table_name, column_name from information_schema.columns where table_schema = 'agency' and is_identity = 'YES'`)
      await tx.unsafe(`select setval(pg_get_serial_sequence('agency.${s.table_name}', '${s.column_name}'), greatest((select coalesce(max(${s.column_name}), 0) from agency.${s.table_name}), 1))`);
    if (verifyOnly) throw Object.assign(new Error("verify-only"), { counts });
    return counts;
  }).catch((e) => { if (e.message === "verify-only") return { ...e.counts, _rolledBack: true }; throw e; });

  const bad = Object.entries(b.counts).filter(([t, n]) => t !== "auth_users" && result[t] !== n);
  console.log(JSON.stringify({ restored: !result._rolledBack, tables: order.length, rows: Object.values(b.counts).reduce((a, n) => a + n, 0),
    mismatches: bad.map(([t, n]) => `${t}: backup ${n}, restored ${result[t]}`) }, null, 1));
  process.exitCode = bad.length ? 1 : 0;
} catch (e) {
  console.error(`Restore failed, nothing was changed: ${e.message}`);
  process.exitCode = 1;
} finally { await sql.end(); }
