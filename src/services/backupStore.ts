import "server-only";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { asSystem } from "@/db/sql";
import { exportAgency } from "@/services/backup";

/**
 * Automatic backups on the hosting server's own disk (the free database plan keeps none). The scheduler writes one gzip JSON
 * snapshot per workspace per day into a private folder in the hosting account's home directory: outside the website's public
 * folder and outside the app folder that each deploy replaces. The newest KEEP files per workspace are kept.
 * Files hold personal data and password hashes: the folder is 0700, files 0600, and only the workspace owner can download them.
 */
export const KEEP = 14;
export const backupDir = () => process.env.BACKUP_DIR || path.join(os.homedir(), "growth-os-backups");

const prefix = (agencyId: string) => `growth-os-${agencyId}-`;
/** Exact shape of a stored file name; anything else is refused (no path tricks). */
export const BACKUP_FILE = /^growth-os-[0-9a-f-]{36}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json\.gz$/;
export const fileBelongsTo = (name: string, agencyId: string) => BACKUP_FILE.test(name) && name.startsWith(prefix(agencyId));

export type StoredBackup = { name: string; bytes: number; created_at: Date };

/** Writes one snapshot of the workspace and prunes old ones. Atomic: written to a temp file, then renamed. */
export async function saveBackup(agencyId: string): Promise<{ name: string; bytes: number; pruned: number }> {
  const dir = backupDir();
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.chmod(dir, 0o700).catch(() => {});
  const b = await exportAgency(agencyId);
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(b)));
  const name = `${prefix(agencyId)}${b.created_at.replace(/[:.]/g, "-").slice(0, 19)}.json.gz`;
  const tmp = path.join(dir, `.${name}.tmp`);
  await fs.writeFile(tmp, gz, { mode: 0o600 });
  await fs.rename(tmp, path.join(dir, name));
  const all = (await listBackups(agencyId)).slice(KEEP);
  for (const old of all) await fs.unlink(path.join(dir, old.name)).catch(() => {});
  return { name, bytes: gz.length, pruned: all.length };
}

/** Newest first. Empty when the folder doesn't exist yet. */
export async function listBackups(agencyId: string): Promise<StoredBackup[]> {
  const names = await fs.readdir(backupDir()).catch(() => [] as string[]);
  const out: StoredBackup[] = [];
  for (const name of names.filter((n) => fileBelongsTo(n, agencyId))) {
    const st = await fs.stat(path.join(backupDir(), name)).catch(() => null);
    if (st) out.push({ name, bytes: st.size, created_at: st.mtime });
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

export async function readBackup(agencyId: string, name: string): Promise<Buffer | null> {
  if (!fileBelongsTo(name, agencyId)) return null;
  return fs.readFile(path.join(backupDir(), name)).catch(() => null);
}

/** Scheduler job: every workspace, one file each. A failing workspace doesn't stop the others. */
export async function runScheduledBackups(deadline: number) {
  const agencies = await asSystem((tx) => tx<{ id: string }[]>`select id from agency.agencies order by created_at`);
  const done: { agency: string; bytes: number; pruned: number }[] = [], failed: { agency: string; error: string }[] = [];
  for (const a of agencies) {
    if (Date.now() > deadline) break;
    try { const r = await saveBackup(a.id); done.push({ agency: a.id, bytes: r.bytes, pruned: r.pruned }); }
    catch (e) { failed.push({ agency: a.id, error: e instanceof Error ? e.message : String(e) }); }
  }
  if (!done.length && failed.length) throw new Error(`Backup failed: ${failed[0].error}`);
  return { dir: backupDir(), bytes: done.reduce((s, d) => s + d.bytes, 0), done, failed };
}
