import "server-only";
import { asSystem } from "@/db/sql";

/**
 * Workspace backup (the free Supabase plan keeps no backups). One consistent snapshot (single transaction) of every row that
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
  return asSystem(async (tx) => {
    await tx`set transaction isolation level repeatable read`; // one consistent snapshot across all tables
    const tables: Record<string, Record<string, unknown>[]> = {};
    const rows = async (name: string, q: Promise<{ r: Record<string, unknown> }[]>) => { tables[name] = (await q).map((x) => x.r); };
    await rows("agencies", tx`select to_jsonb(t) as r from agency.agencies t where id = ${agencyId}`);
    // Every agency-scoped table (has agency_id), read from the catalog so a table added by a later migration is never left out.
    // Order doesn't matter here: the restore script sorts by foreign keys.
    const scoped = await tx<{ t: string }[]>`select c.table_name as t from information_schema.columns c
      join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
      where c.table_schema = 'agency' and c.column_name = 'agency_id' order by 1`;
    for (const { t } of scoped) await rows(t, tx.unsafe(`select to_jsonb(t) as r from agency."${t.replace(/"/g, '""')}" t where agency_id = $1`, [agencyId]) as never);
    await rows("auth_users", tx`select jsonb_build_object('id', u.id, 'email', u.email) as r from auth.users u join agency.profiles p on p.id = u.id where p.agency_id = ${agencyId}`);
    await rows("credentials", tx`select to_jsonb(c) as r from agency.credentials c join agency.profiles p on p.id = c.user_id where p.agency_id = ${agencyId}`);
    const migrations = (await tx<{ name: string }[]>`select name from public.scapeos_migrations order by name`).map((m) => m.name);
    const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
    return { format: BACKUP_FORMAT, version: BACKUP_VERSION, created_at: new Date().toISOString(), agency_id: agencyId, migrations, tables, counts };
  });
}
