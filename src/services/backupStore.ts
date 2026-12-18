import "server-only";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { asSystem } from "@/db/sql";
import { exportAgency } from "@/services/backup";

/**
 * Automatic backups kept OUTSIDE the database (the free database plan keeps none). The scheduler writes one gzip JSON
 * snapshot per workspace per day; the newest KEEP per workspace are kept. Two places to keep them:
 *  - BACKUP_STORE=blobs (Netlify): a private Netlify Blobs store. Not public; only this site's server code can read it.
 *  - otherwise: a private folder on the server's own disk (0700 folder, 0600 files), outside the app folder each deploy replaces.
 * Files hold personal data and password hashes: only the workspace owner can download them (see /api/backup).
 */
export const KEEP = 14;
export const backupDir = () => process.env.BACKUP_DIR || path.join(os.homedir(), "growth-os-backups");
export const backupLocation = () => (useBlobs() ? "Netlify Blobs (private store)" : "the hosting server's disk");
const useBlobs = () => process.env.BACKUP_STORE === "blobs";
const STORE = "growth-os-backups";

const prefix = (agencyId: string) => `growth-os-${agencyId}-`;
/** Exact shape of a stored file name; anything else is refused (no path tricks). */
export const BACKUP_FILE = /^growth-os-[0-9a-f-]{36}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json\.gz$/;
export const fileBelongsTo = (name: string, agencyId: string) => BACKUP_FILE.test(name) && name.startsWith(prefix(agencyId));

export type StoredBackup = { name: string; bytes: number; created_at: Date };

type Driver = {
  put(name: string, data: Buffer): Promise<void>;
  list(agencyId: string): Promise<StoredBackup[]>;
  read(name: string): Promise<Buffer | null>;
  remove(name: string): Promise<void>;
};

const diskDriver: Driver = {
  async put(name, data) {
    const dir = backupDir();
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.chmod(dir, 0o700).catch(() => {});
    const tmp = path.join(dir, `.${name}.tmp`);
    await fs.writeFile(tmp, data, { mode: 0o600 });
    await fs.rename(tmp, path.join(dir, name)); // atomic: readers never see a half-written file
  },
  async list(agencyId) {
    const names = await fs.readdir(backupDir()).catch(() => [] as string[]);
    const out: StoredBackup[] = [];
    for (const name of names.filter((n) => fileBelongsTo(n, agencyId))) {
      const st = await fs.stat(path.join(backupDir(), name)).catch(() => null);
      if (st) out.push({ name, bytes: st.size, created_at: st.mtime });
    }
    return out;
  },
  read: (name) => fs.readFile(path.join(backupDir(), name)).catch(() => null),
  remove: (name) => fs.unlink(path.join(backupDir(), name)).catch(() => {}),
};

async function blobStore() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: STORE, consistency: "strong" });
}

const blobsDriver: Driver = {
  async put(name, data) {
    const store = await blobStore();
    const body = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    await store.set(name, body, { metadata: { bytes: data.length, created_at: new Date().toISOString() } });
  },
  async list(agencyId) {
    const store = await blobStore();
    const { blobs } = await store.list({ prefix: prefix(agencyId) });
    const out: StoredBackup[] = [];
    for (const b of blobs.filter((x) => fileBelongsTo(x.key, agencyId))) {
      const m = await store.getMetadata(b.key).catch(() => null);
      const meta = (m?.metadata ?? {}) as { bytes?: number; created_at?: string };
      out.push({ name: b.key, bytes: Number(meta.bytes ?? 0), created_at: new Date(meta.created_at ?? Date.now()) });
    }
    return out;
  },
  async read(name) {
    const store = await blobStore();
    const ab = await store.get(name, { type: "arrayBuffer" }).catch(() => null);
    return ab ? Buffer.from(ab) : null;
  },
  async remove(name) {
    const store = await blobStore();
    await store.delete(name).catch(() => {});
  },
};

const driver = () => (useBlobs() ? blobsDriver : diskDriver);

/** Writes one snapshot of the workspace and prunes old ones. */
export async function saveBackup(agencyId: string): Promise<{ name: string; bytes: number; pruned: number }> {
  const b = await exportAgency(agencyId);
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(b)));
  const name = `${prefix(agencyId)}${b.created_at.replace(/[:.]/g, "-").slice(0, 19)}.json.gz`;
  await driver().put(name, gz);
  const old = (await listBackups(agencyId)).slice(KEEP);
  for (const o of old) await driver().remove(o.name);
  return { name, bytes: gz.length, pruned: old.length };
}

/** Newest first. Empty when nothing is stored yet. */
export async function listBackups(agencyId: string): Promise<StoredBackup[]> {
  const all = await driver().list(agencyId).catch(() => [] as StoredBackup[]);
  return all.sort((a, b) => b.name.localeCompare(a.name));
}

export async function readBackup(agencyId: string, name: string): Promise<Buffer | null> {
  if (!fileBelongsTo(name, agencyId)) return null;
  return driver().read(name);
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
  return { store: useBlobs() ? "blobs" : backupDir(), bytes: done.reduce((s, d) => s + d.bytes, 0), done, failed };
}
