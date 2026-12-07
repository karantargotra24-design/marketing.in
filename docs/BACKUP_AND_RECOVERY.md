# Backup and recovery

**Updated:** 7 Dec 2026 · **Applies to:** staging now, and production on `os.scapemedia.in` after approval.
Earlier detail: BACKUP_AND_CONTINUITY.md, BACKUP_AND_RECOVERY_VERIFICATION.md.

## What is backed up, and how

| Asset | Mechanism | Verified |
|---|---|---|
| **Application code** | GitHub `karantargotra24-design/marketing.in`, branch `ccr-f9efde9b-s15aac`, pushed after every change | ✅ |
| **Deployments** | Every Hostinger build is versioned; any earlier build or commit can be redeployed (ROLLBACK.md) | ✅ |
| **Database schema** | 10 migrations in `supabase/migrations`, recorded in `public.scapeos_migrations` | ✅ Rebuilt from scratch on every local test run |
| **Workspace data (automatic)** | Daily, by the scheduler: one gzip JSON snapshot per workspace in `~/growth-os-backups` on the Hostinger account (outside the website folder, not web-reachable; folder 0700, files 0600). Newest 14 kept. Listed in **Settings → System → Backup** with Download and **Back up now** | ✅ Verified locally (12 checks) and on staging |
| **Workspace data (manual)** | **Settings → System → Download a fresh copy** (owner only) | ✅ Verified (below) |
| **Database login** | `supabase/roles/growthos_app.sql` (recreate with a new password) | ✅ |
| **Secrets** | Hostinger environment variables only. Keep a copy in your password manager | Owner |
| **DNS** | Zone export `docs/backup/dns-scapemedia.in.json`, plus Hostinger's own DNS snapshots | ✅ |

**Why the in-app backup exists:** the free Supabase plan keeps **no automatic backups**.
- Supabase Pro adds daily backups (7 days). It costs money, so it's your decision.
- The in-app backup works on any plan. It does not replace off-site storage.

### What the backup file contains
- **Included:**
  - every row of the workspace (agency settings, clients, leads, pipeline, tasks, activities, content, campaigns and metrics, automations and runs, AI agents and conversations, messages, calls, billing plans/subscriptions/invoices/events, integration statuses, notifications, audit log, Meta lead events);
  - the team and client logins with their **password hashes** (so people can sign in after a restore).
- **Not included:** active sessions (everyone signs in again) and global job logs.
- **Consistency:** one consistent snapshot (a single repeatable-read transaction).
- **Isolation:** only the downloading owner's workspace, checked live: a test workspace's backup contained none of ScapeMedia's data.

> The file contains personal data and password hashes.
> - Keep it encrypted and off-site, e.g. an encrypted drive or a password-manager attachment.
> - Never email it or put it in Git.
> - Downloads are limited to 3 per hour and recorded in the audit log.

## Routine (until a paid backup plan exists)
1. Daily copies are automatic. **Weekly**, download the newest one from Settings → System and keep it off the server (the server copies are lost if the hosting account is). Also before every migration.
2. Keep the last 4 weekly files plus the last pre-deployment file.
3. **Monthly:** run the restore drill below against a scratch database.

## Restore (database lost or corrupted)
1. Create an empty Postgres database (new Supabase project, or a local Postgres for a drill).
2. Apply the migrations in order (`node scripts/db.mjs migrate` with `DATABASE_URL` set to the new database's admin connection).
3. Recreate the app login: run `supabase/roles/growthos_app.sql` with a **new** password.
4. Restore the workspace:
   ```
   DATABASE_URL=<admin connection of the NEW database> node scripts/restore-backup.mjs growth-os-backup-….json.gz
   ```
   - Runs in one transaction: all or nothing.
   - Refuses if migrations are missing, or if the workspace already exists (it never overwrites).
   - Prints per-table counts and any mismatches.
   - `--verify-only` does a full dry run and rolls back.
5. Point Hostinger `DATABASE_URL` at the new database (pooler, port 6543) → **Save and redeploy**.
6. Check `/api/health` (`db: up`, migrations 10+), sign in, and spot-check clients and leads.

## Verification evidence (30 Nov 2026)

| Test | Result |
|---|---|
| Local: backup of a workspace filled by the e2e suites, restored into a brand-new database | ✅ 31 tables, 104 rows, **0 mismatches** |
| Content identical (MD5 of every row) for leads, activities, clients, campaign metrics, credentials, audit log | ✅ Identical. The only extra audit row is the "backup downloaded" entry, written after the snapshot |
| Sign-in on the restored database with the original password | ✅ Owner signed in; all 6 leads listed |
| Second restore into the same database | ✅ Refused: "agency already exists", nothing changed |
| **Live staging:** owner download (test workspace) → restored into a fresh local database | ✅ 9 migrations, 0 mismatches, only the owner's own workspace |
| **1 Dec fix:** appointments and lead forms (migration 10) were missing from the backup. The backup now reads every table with `agency_id` from the database catalog, so a future table can't be left out | ✅ Local: owner download with 1 appointment + 1 form → restored into a fresh database (10 migrations): 19 rows, **0 mismatches**, appointment, form and lead present |
| Access control | ✅ Signed out 401; non-owners 403; rate limit 3/hour; audit entry written |

## Other recovery cases

| Event | Action |
|---|---|
| Bad deploy | Redeploy the previous build or commit (ROLLBACK.md). Takes minutes |
| Hostinger site lost | BACKUP_AND_CONTINUITY.md → "Restoring Growth OS staging from scratch" (upload, build, env, health) |
| Leaked secret | Rotate it at the provider, update hPanel → Save and redeploy. The Integration Center re-tests new credentials within 15 minutes |
| Lost Super Admin password | Email reset (once Resend is connected) or a database-level reset by the owner. Never automated |
