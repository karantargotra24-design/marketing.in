import "server-only";
import { db } from "@/db/sql";

/**
 * Workspace backup (the free Supabase plan keeps no backups). One consistent snapshot (a single statement) of every row that
 * belongs to the agency, plus its login rows, as JSON. Restore with scripts/restore-backup.mjs into a database migrated to the
 * same schema version. Sessions (temporary) and global job logs are not included.
 * The file contains personal data and password hashes: owner-only download, keep it encrypted and off-site.
 */
export const BACKUP_FORMAT = "scapemedia-growth-os-backup";
export const BACKUP_VERSION = 1;


export type Backup = {
  format: typeof BACKUP_FORMAT; version: number; created_at: string; agency_id: string; migrations: string[];
  tables: Record<string, Record<string, unknown>[]>; counts: Record<string, number>;
};

export async function exportAgency(agencyId: string): Promise<Backup> {
  // Every agency-scoped table (has agency_id), read from the catalog so a table added by a later migration is never left out.
  // Order doesn't matter here: the restore script sorts by foreign keys.
  const scoped = (await db()<{ t: string }[]>`select c.table_name as t from information_schema.columns c
    join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
    where c.table_schema = 'agency' and c.column_name = 'agency_id' order by 1`).map((r) => r.t);
  // All rows in ONE statement: a single SELECT sees one consistent snapshot of every table (as the old repeatable-read
  // transaction did) and costs one network round trip instead of one per table (the database is far from the app servers).
  const ident = (t: string) => `"${t.replace(/"/g, '""')}"`;
  const agg = (from: string, row = "to_jsonb(x)") => `(select coalesce(json_agg(${row}), '[]'::json) from ${from})`;
  const cols = [
    agg("agency.agencies x where x.id = $1::uuid"),
    ...scoped.map((t) => agg(`agency.${ident(t)} x where x.agency_id = $1::uuid`)),
    agg("auth.users u join agency.profiles p on p.id = u.id where p.agency_id = $1::uuid", "jsonb_build_object('id', u.id, 'email', u.email)"),
    agg("agency.credentials x join agency.profiles p on p.id = x.user_id where p.agency_id = $1::uuid"),
  ];
  const names = ["agencies", ...scoped, "auth_users", "credentials"];
  const [row] = await db().unsafe(
    `select ${cols.map((c, i) => `${c} as c${i}`).join(", ")}, (select coalesce(json_agg(name order by name), '[]'::json) from public.scapeos_migrations) as migrations`,
    [agencyId]) as unknown as Record<string, unknown>[];
  const tables: Record<string, Record<string, unknown>[]> = Object.fromEntries(names.map((n, i) => [n, row[`c${i}`] as Record<string, unknown>[]]));
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, created_at: new Date().toISOString(), agency_id: agencyId, migrations: row.migrations as string[], tables, counts };
}
