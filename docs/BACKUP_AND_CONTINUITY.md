# Backup and business continuity

Verified 30 Nov 2026. Nothing was deleted, renewed or purchased.

## Current status (verified, not assumed)

| Item | Status | How verified |
|---|---|---|
| Hostinger "Unlimited Web Hosting" (order 1010345655) | **non_renewing, expires 13 Dec 2026 10:47 UTC** (auto-renew off) | Hostinger billing API, 30 Nov |
| Business Email ×2, Reach 100 | Trials (separate subscriptions) | Hostinger billing API |
| Growth OS data | Supabase `growth-os-staging` (Mumbai, free tier), **not on Hostinger** | Supabase connector |
| Existing CRM (`crm.scapemedia.in`) | Hostinger MySQL `…_crmapp` + files in `public_html/crm` | Hostinger API (Phase 4) |

**If the hosting lapses on 13 Dec** (Hostinger help pages; sources in HOSTINGER_ACCOUNT_AUDIT.md §9):
- All sites on the plan go offline: scapemedia.in, crm.scapemedia.in, pahadiorigin.com and Growth OS staging.
- Renewal within 30 days restores the sites.
- After 30 days the plan and its backups are deleted.
- Email is not restored by renewing the hosting.
- Growth OS **data** is safe in Supabase. Only the app host goes down.

## Backup checklist (do before 13 Dec)

| What | Where it lives | How to back it up | Status |
|---|---|---|---|
| **Application source** | GitHub `karantargotra24-design/marketing.in`, branch `ccr-f9efde9b-s15aac` | Already off-site in Git; every change is pushed | ✅ Current (HEAD pushed) |
| **Growth OS database** | Supabase `growth-os-staging` | `scripts/backup.sh` with a direct or session connection from a machine that can reach Supabase: your computer, or Hostinger SSH. **Supabase free tier has no downloadable backups**; Pro adds daily backups. | ⚠️ Not run against staging. This sandbox can't open a Postgres connection (its proxy only carries HTTPS). The script and the restore drill were verified locally in Phase 3. Staging holds no business data yet. |
| **Existing CRM database** (MySQL `…_crmapp`) | Hostinger | hPanel → Databases → phpMyAdmin → Export, or hPanel → Files → Backups → download the database backup | ❌ **You:** download before 13 Dec |
| **Existing CRM + website files** | Hostinger `public_html` | hPanel → Files → Backups → download files backup | ❌ **You:** download before 13 Dec |
| **Uploaded files** | Growth OS stores no user uploads (CSV imports are parsed into the database) | — | n/a |
| **Environment variables (names only)** | Hostinger → staging site → Node.js | Names: `APP_URL`, `SESSION_SECRET`, `CRON_SECRET`, `HEALTH_TOKEN`, `SETUP_TOKEN`, `DATABASE_URL`. Values: keep in your password manager; they are **not** in Git or reports. | ✅ Inventory recorded here |
| **Database login** | Supabase role `growthos_app` (staging only) | Recreate any time with `supabase/roles/growthos_app.sql` and a new password | ✅ Documented |
| **Domain and DNS** | `scapemedia.in` zone at Hostinger nameservers (A, AAAA, MX, SPF, DKIM ×5, DMARC, `www`, `crm` ALIAS, `www.crm`) | hPanel → Domains → DNS → export or screenshot the zone. The registrar is outside this Hostinger account. | ❌ **You:** export before 13 Dec |
| **Scheduler** | Hostinger cron `*/15 * * * *` → `POST /api/cron` (bearer `CRON_SECRET`) | Recreate from DEPLOYMENT.md §6 | ✅ Documented |
| **Deployment instructions** | DEPLOYMENT.md, `.hostinger/site.json` | In Git | ✅ |

## Restoring Growth OS staging from scratch (if the Hostinger site is lost)

1. Create a Node.js website on a Hostinger plan, with a free subdomain or an approved domain.
2. Upload `git archive` of the branch. Build with Node 22, app type Next.js, build script **`build:webpack`**.
3. Set the 6 environment variables. `DATABASE_URL` format:
   - `postgresql://growthos_app.<project-ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require`
4. Add the cron job (DEPLOYMENT.md §6).
5. Check `/api/health` with `HEALTH_TOKEN`: it must show `db: up` and 7 migrations.

The database itself is untouched by a hosting loss.
