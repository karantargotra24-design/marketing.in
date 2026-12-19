import zlib from "node:zlib";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { getSessionUser } from "@/services/auth";
import { exportAgency } from "@/services/backup";
import { rateLimit } from "@/lib/rateLimit";
import { readBackup } from "@/services/backupStore";

/**
 * Owner-only workspace backup download (gzip JSON): a fresh snapshot, or ?file= one stored by the daily automatic backup. Rate-limited and audited. Never cached.
 * Contains personal data and password hashes: store encrypted, off-site.
 */
export async function GET(req: Request) {
  const u = await getSessionUser();
  if (!u || u.role !== "owner" || u.mustChangePassword) return new Response("Not allowed", { status: 403 });
  // ?file=<name>: one of this workspace's automatic backups stored on the hosting disk.
  const file = new URL(req.url).searchParams.get("file");
  if (file) {
    if (!rateLimit(`backup-file:${u.userId}`, 20, 60 * 60_000).ok) return new Response("Too many downloads, try again within the hour", { status: 429 });
    const buf = await readBackup(u.agencyId, file);
    if (!buf) return new Response("Backup not found", { status: 404 });
    await asUser(u.userId, (tx) => audit(tx, u, "backup.download_stored", "agency", u.agencyId, { file, bytes: buf.length }));
    return new Response(new Uint8Array(buf), { headers: { "content-type": "application/gzip", "content-disposition": `attachment; filename="${file}"`,
      "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  }
  if (!rateLimit(`backup:${u.userId}`, 3, 60 * 60_000).ok) return new Response("Too many backups, try again within the hour", { status: 429 });
  const b = await exportAgency(u.agencyId);
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(b)));
  await asUser(u.userId, (tx) => audit(tx, u, "backup.download", "agency", u.agencyId, { counts: b.counts, bytes: gz.length }));
  const stamp = b.created_at.replace(/[:.]/g, "-").slice(0, 19);
  return new Response(gz, { headers: { "content-type": "application/gzip", "content-disposition": `attachment; filename="growth-os-backup-${stamp}.json.gz"`,
    "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
