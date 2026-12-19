# Backup and recovery verification (Phase 6)

**Date:** 30 Nov 2026. Nothing was deleted, overwritten, restored or purchased.

| Item | What exists | Verified how | Status |
|---|---|---|---|
| **Application source** | GitHub `karantargotra24-design/marketing.in`, branch `ccr-f9efde9b-s15aac`, pushed after every change | `git fetch` + clean working tree; HEAD = origin | ✅ **Verified** |
| **Deployment** | Every Hostinger build is versioned (`hbuilds/versions/<uuid>`); build settings stored (Node 22, `build:webpack`) | Hostinger API: builds list + settings | ✅ **Verified** |
| **Migration history** | 8 migrations in Git (`supabase/migrations`) and recorded on staging (`public.scapeos_migrations`), identical lists | Repo vs staging query | ✅ **Verified** |
| **Schema restore** | Rebuilding the whole schema from Git onto an empty database | Done on every local test run in this phase (fresh DB → 8 migrations → 6/6 RLS suites + 4 browser suites pass) | ✅ **Verified (local)** |
| **Database data backup** | **None automatic.** Supabase **free plan has no daily backups** (Supabase docs: Pro/Team/Enterprise only; free projects should export with `supabase db dump`) | Supabase documentation | ❌ **Not verified: no backup exists yet.** Requires owner action (below) |
| **Database restore drill** | `scripts/backup.sh` + restore drill | Verified locally in Phase 3 (row counts matched) | ✅ Local only. ⛔ Not run against staging: this sandbox can't open a Postgres connection |
| **Environment inventory** | Hostinger: `APP_URL`, `CRON_SECRET`, `DATABASE_URL`, `HEALTH_TOKEN`, `SESSION_SECRET` (names only) | Hostinger API | ✅ Values are **not** stored in Git or reports; keep them in your password manager |
| **Database login** | `growthos_app` (staging); grants in `supabase/roles/growthos_app.sql` | Staging SQL | ✅ Recreatable; a new password is needed after any Supabase restore (Supabase backups don't keep custom-role passwords) |
| **DNS** | Zone export saved to `docs/backup/dns-scapemedia.in.json` (15 record sets: A, AAAA, ALIAS, CNAME, MX, TXT). Hostinger also keeps **8 DNS snapshots** (latest 19 Nov: "Hosting CDN enabled") | Hostinger DNS API (read-only) | ✅ **Verified**. No DNS change was made |
| **Hostinger files + MySQL** (existing site and `crm.scapemedia.in`) | hPanel backups. The API offers no web-hosting backup listing | — | ⚠️ **You:** download in hPanel → Files → Backups before **13 Dec** (plan non-renewing) |
| **Scheduler** | Hostinger cron `*/15 * * * *` → `/api/cron` | Hostinger API | ✅ Documented in DEPLOYMENT.md |

## Owner actions to complete backup coverage

1. **Database:** do one of these.
   - (a) From your computer, run `npx supabase db dump --db-url "<staging session URL>" -f growth-os-YYYYMMDD.sql`, plus `--data-only` for data. Keep the files off-site.
   - (b) Upgrade the Supabase project to **Pro**: daily backups, 7 days retention. This is a purchase, so it's your decision.
2. **Hostinger:** download the files + MySQL backups for `scapemedia.in` / `crm.scapemedia.in` before 13 Dec.
3. **Secrets:** keep the staging secrets file contents in your password manager.

## Recovery runbook (executable)

1. **App host lost:** follow BACKUP_AND_CONTINUITY.md, "Restoring Growth OS staging from scratch". This was proven during this phase's deployments: upload → build → env → health `db: up`.
2. **Database lost** (staging, free plan):
   1. Create a new Supabase project.
   2. Apply the 8 migrations in order.
   3. Run `supabase/roles/growthos_app.sql` with a new password.
   4. Restore data from the latest `db dump`.
   5. Update `DATABASE_URL` in Hostinger.
   6. Check `/api/health`.
3. **Bad deploy:** redeploy the previous build or commit (ROLLBACK.md).
