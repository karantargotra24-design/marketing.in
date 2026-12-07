# Hostinger account audit (live API, read-only, 30 Nov 2026)

Source: the official Hostinger API (`developers.hostinger.com`), using your API token stored as an environment network secret. Every call was a read-only GET, and nothing in the account was changed.

## 1. Account access ✅
Authenticated. The subscriptions, orders, websites, domains, DNS, cron, database and Node.js build endpoints all returned 200.

## 2. Subscriptions

| Subscription | Status | Billing | Expires |
|---|---|---|---|
| **Unlimited Web Hosting** (order `1010345655`, plan `hostinger_unlimited_v6`) | **non_renewing** | Monthly | **13 Dec 2026** |
| Starter Business Email (×2) | In trial | Yearly | 24 Dec 2026 / renews 13 Dec 2026 |
| Reach 100 | In trial | Yearly | 13 Nov 2027 |

> ⚠️ **The web hosting is set not to renew and expires on 13 Dec 2026.** Every site on it goes offline when it lapses, including the planned Growth OS. Renewing (or turning auto-renew on) is your decision; nothing was changed.

## 3. Node.js support ✅ (proven on this account)
- An existing Node.js website already runs on this order: `polite-cornflowerblue-cod-26.hostingersite.com`.
  - It runs on **Node 22** with npm.
  - It was deployed from an **archive upload** (`scapemedia-crm-production.zip`), and its builds report `completed`.
- That is exactly the deployment path the Growth OS uses (archive → `npm ci` → `npm run build` → `npm start`).
- The API exposes build settings, environment variables, build logs, runtime logs and server restart for Node.js apps.

## 4. Resource limits
- The API has **no endpoint for plan resource limits**, so these come from Hostinger's published plan documentation:
  - 3 GB RAM, 2 CPU.
  - 120 s request limit.
  - No background workers.
- The scheduler is already designed around these limits.

## 5. Websites, domains, subdomains

| Website | Type |
|---|---|
| `scapemedia.in` | Static/PHP (untouched) |
| `crm.scapemedia.in` | Subdomain, PHP + MySQL database `…_crmapp` (untouched) |
| `pahadiorigin.com` | Addon site |
| `polite-cornflowerblue-cod-26.hostingersite.com` | **Node.js** (archive deploy, Node 22) |
| 3 × `*.hostingersite.com` | Temporary sites (main + 2 addons) |

- **DNS for `scapemedia.in`:** hosted at Hostinger (A, AAAA, MX, SPF/DKIM/DMARC, `www`, `crm` ALIAS to Hostinger CDN).
- **`os` / `staging-os`:** no records exist, so both names are free.
- **Domain portfolio:** empty. `scapemedia.in` is not registered through this Hostinger account; only its DNS is hosted here.

## 6. Can `os.scapemedia.in` host the Growth OS?
**Yes, technically.**
- A Node.js website on this plan works (proven above).
- The subdomain name is free.
- Creating it only adds a DNS record inside the Hostinger zone.

The open conditions are:
1. The hosting expires on 13 Dec 2026 unless renewed.
2. Outbound Postgres connectivity from Hostinger to Supabase hasn't been tested yet (finding M1).

## 7. Deployment and database options
- **Deploy:** archive upload or Git repository; Node version, entry file and env vars are set through the build-settings API (or hPanel).
- **Database on Hostinger:** **MySQL only** (`srv…hstgr.io:3306`, 3 GB per database). The Growth OS is built on **PostgreSQL** with row-level security, so it stays on **Supabase**. Hostinger's MySQL is not a drop-in replacement.
- **Remote MySQL connections:** none configured; not needed.
- **Cron:** no cron jobs exist yet; the API supports creating one for `POST /api/cron` every 15 minutes.

## 8. Hostinger-only deployment plan (each live step needs your approval)
1. **Decide on hosting renewal** before 13 Dec (your call; no purchase made).
2. **Staging:** create a Node.js website on a **free `*.hostingersite.com` temporary domain**, which needs no DNS change, or on `staging-os.scapemedia.in`.
   - Archive upload, then build on Node 22.
   - Env vars from the prepared staging file.
   - `DATABASE_URL` from Supabase `growth-os-staging`, entered by you in hPanel.
3. Confirm `/api/health` reports `db: up` (closes M1), then run the 3 e2e suites against staging.
4. **Production:**
   - Resume Supabase `marketing-os`, back up, migrate.
   - Create `os.scapemedia.in` (DNS record inside the Hostinger zone), SSL + Force HTTPS.
   - Deploy, add the cron job, bootstrap the owner.
5. `scapemedia.in`, `crm.scapemedia.in` and their database stay untouched throughout.

## 9. Subscription expiry: what actually happens (researched 30 Nov 2026)

**Our account:** the API reports "Unlimited Web Hosting" (order `1010345655`) as **non_renewing**, expiring **13 Dec 2026**. You plan to decide after 30 Dec. Nothing was renewed or purchased.

**Hostinger's own help pages:**
- **Expired, unpaid plan:** websites **stop working at expiry**. In hPanel only "add tag" and "delete site" remain. Renewing brings the websites back automatically.
- **Reactivation window:** a plan can be reactivated **within 30 days of expiry**. That's roughly until 12 Jan 2027 for a 13 Dec expiry.
- **Backups:** downloadable only while the plan is in Expired status (those 30 days).
  - **After 30 days** the plan is permanently deleted, can't be restored, and its backups are gone.
  - One Hostinger guide mentions that Customer Success *may* provide a file backup up to 90 days after expiry. That is support-dependent, not guaranteed.
- **Email:** stored separately. Reactivating the hosting doesn't restore email. Your Business Email subscriptions are separate items.
- **Termination:** deletes all associated data (files, databases, email). Hostinger recommends downloading backups first.

**What that means if you renew on 30 Dec:**

| Item | 13 Dec → 30 Dec | After renewing on 30 Dec |
|---|---|---|
| `scapemedia.in`, `crm.scapemedia.in`, `pahadiorigin.com` | **Offline** | Restored automatically (within the 30-day window) |
| Growth OS staging site | **Offline** | Restored; the app needs a restart/redeploy |
| Growth OS data | **Unaffected**: it lives in Supabase, not Hostinger | — |
| Hostinger MySQL `…_crmapp` (existing CRM) | Unreachable | Restored with the plan |

**Before 13 Dec (no purchase needed):**
1. Download hPanel backups of files and databases for all sites, especially the existing CRM's MySQL database.
2. Keep the Growth OS backup routine running against Supabase (`scripts/backup.sh`).
3. If ~17 days of downtime for scapemedia.in is not acceptable, renew before 13 Dec instead. That's your call.

Sources:
- [What to do if your hosting plan becomes inactive](https://www.hostinger.com/support/4146981-what-to-do-if-your-hosting-plan-becomes-inactive-at-hostinger/)
- [How to reactivate an expired hosting plan](https://www.hostinger.com/support/8291133-how-to-restore-an-expired-hosting-plan-in-hostinger/)
- [How to download backups](https://www.hostinger.com/support/5981435-how-to-download-backups-at-hostinger/)
- [Manual internal migration (90-day note)](https://www.hostinger.com/support/how-to-migrate-an-internal-website-manually-at-hostinger/)
- [Hosting agreement](https://www.hostinger.com/legal/hosting-agreement)

## 10. Permanent domain: `crm.scapemedia.in` is taken

Read-only audit, 30 Nov:
- **What's there:** `crm.scapemedia.in` is a **live, separate application**, a JavaScript single-page app titled "ScapeMedia CRM — Conversational Marketing OS".
- **How it's served:** through Hostinger's CDN (`ALIAS` record), from `public_html/crm`, with its own MySQL database (`…_crmapp`).
- **Decision:** using that name for the Growth OS would replace or disconnect it, so **it must not be used**.
- **Free alternatives (public DNS: no record):** **`growth.scapemedia.in`** (recommended), `os.scapemedia.in`.
- **To go live:**
  1. You approve the name.
  2. Create a Node.js website for that subdomain in hPanel. This adds one record inside the existing Hostinger DNS zone and touches no other record.
  3. Enable SSL and Force HTTPS.
  4. Set the production environment variables.
  5. Deploy the same archive with build script `build:webpack`.
- **Nothing has been changed in DNS.**
