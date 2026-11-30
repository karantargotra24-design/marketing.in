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

/** Every agency-scoped table (has agency_id). Order doesn't matter here: the restore script sorts by foreign keys. */
const AGENCY_TABLES = ["activities", "ad_insights", "ai_agents", "ai_conversations", "ai_messages", "audit_logs", "automation_runs", "automations",
  "billing_events", "billing_plans", "calls", "campaign_metrics", "campaigns", "client_subscriptions", "client_users", "clients", "content_posts",
  "error_events", "integrations", "invoices", "leads", "messages", "meta_lead_events", "notifications", "pipeline_stages", "profiles", "sync_runs",
  "tasks", "voice_agents"] as const;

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
    for (const t of AGENCY_TABLES) await rows(t, tx.unsafe(`select to_jsonb(t) as r from agency.${t} t where agency_id = $1`, [agencyId]) as never);
    await rows("auth_users", tx`select jsonb_build_object('id', u.id, 'email', u.email) as r from auth.users u join agency.profiles p on p.id = u.id where p.agency_id = ${agencyId}`);
    await rows("credentials", tx`select to_jsonb(c) as r from agency.credentials c join agency.profiles p on p.id = c.user_id where p.agency_id = ${agencyId}`);
    const migrations = (await tx<{ name: string }[]>`select name from public.scapeos_migrations order by name`).map((m) => m.name);
    const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
    return { format: BACKUP_FORMAT, version: BACKUP_VERSION, created_at: new Date().toISOString(), agency_id: agencyId, migrations, tables, counts };
  });
}
