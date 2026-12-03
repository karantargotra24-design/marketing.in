# Production deployment guide: os.scapemedia.in

**Status (1 Dec 2026): LIVE on https://os.scapemedia.in** (approved by the owner).

| Item | State |
|---|---|
| Hostinger site | `os.scapemedia.in` on the existing plan (order 1010345655); DNS auto-created by Hostinger (ALIAS → CDN); HTTPS + HSTS live. `crm.scapemedia.in` untouched (200) |
| Database | Supabase `growth-os-production` (`gixmqneepjzazkeghecz`, ap-south-1, free plan), pooler cluster **aws-0**. 11 migrations, 36 tables; schema fingerprint identical to staging (columns, constraints, policies, functions, triggers, indexes, table and column grants) |
| App login | `growthos_app` (BYPASSRLS, conn limit 20), password set from a locally computed SCRAM verifier |
| Env (7) | DATABASE_URL, APP_URL, SESSION_SECRET, CRON_SECRET, HEALTH_TOKEN, OUTBOUND_WEBHOOK_SECRET, SETUP_TOKEN: all new, none shared with staging |
| Scheduler | Hostinger cron `*/15` → `/api/cron` |
| Health | `ok: true`, db up, 11 migrations, cron fresh, 0 errors |
| Data | Empty: no staging or client data copied |
| Next | Owner creates the Super Admin at `/setup` (setup locks permanently afterwards); add provider keys one by one; upgrade DB to Pro before paying clients; renew Hostinger before 13 Dec |

*(Original preparation notes below.)*
- Every step that changes DNS, creates paid resources, promotes a database or touches the main domain is marked **🔒 APPROVAL**.
- Nothing marked that way has been done.
- Staging stays as it is: https://engaged-slateblue-quetzal-61.hostingersite.com

## 0. Facts verified today (read-only)

| Item | Finding |
|---|---|
| `os.scapemedia.in` | **Does not exist yet** (DNS NXDOMAIN), so there's no conflict |
| `scapemedia.in` DNS | Hosted on Hostinger (`pixel/byte.dns-parking.com`), so records can be added from this account |
| `crm.scapemedia.in` | Existing live site (Hostinger subdomain). **Not touched; not used by Growth OS** |
| Hostinger plan | Unlimited Web Hosting, order `1010345655`: **non_renewing, expires 13 Dec 2026** (₹799/month to renew). All sites go offline at expiry |
| Supabase | `growth-os-staging` active (ap-south-1). `marketing-os` and `scapemedia-academy` paused. Free plan: no backups; inactive projects pause after a week |
| App | Next.js 16 standalone on Node 22, `build:webpack`. 10 migrations (35 agency tables, all with RLS). Least-privilege DB login `growthos_app` |

## 1. Decisions you need to make (blockers)

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 🔒 | **Hosting renewal** | Renew `Unlimited Web Hosting` (or turn auto-renew on) before 13 Dec | Renew. Without it, production goes offline on 13 Dec |
| D2 🔒 | **Production database** | (a) New Supabase project `growth-os-prod`, free, no backups. (b) Same on **Pro** ($25/month): daily backups, no pausing. (c) Promote the staging database | **(b)**. If cost matters now, (a) plus the weekly in-app backup (BACKUP_AND_RECOVERY.md) |
| D3 🔒 | **Workspace data in production** | (a) Restore the staging ScapeMedia workspace (keeps `admin@scapemedia.in` and its password, plus the demo client). (b) Start empty and run one-time setup | **(a)**: your Super Admin is preserved exactly; delete the demo client afterwards if you want |
| D4 🔒 | **Live payment keys** | Keep Razorpay in test mode in production at first, or set live keys + `RAZORPAY_ALLOW_LIVE=1` | Test mode until a test-mode payment cycle has passed on staging |

## 2. Deployment steps (after approval)

| Step | Action | Who |
|---|---|---|
| 1 🔒 | Renew Hostinger hosting (D1) | You (payment) |
| 2 🔒 | Create Supabase `growth-os-prod` in **ap-south-1** (D2) | Me, after approval |
| 3 | Apply all migrations (`scripts/db.mjs migrate`, or the Supabase connector) and verify RLS (6 SQL suites) | Me |
| 4 | Create the `growthos_app` login with a generated password (`supabase/roles/growthos_app.sql`). Build the pooler `DATABASE_URL` (port 6543, `sslmode=require`) | Me |
| 5 🔒 | Settings → System → **Download backup** on staging (as Super Admin) → `scripts/restore-backup.mjs` into prod → counts verified (D3) | You download; I restore |
| 6 🔒 | Create the Hostinger Node.js website **os.scapemedia.in** on the same order. Hostinger adds the DNS record (A/AAAA) in the `scapemedia.in` zone; nothing else in the zone changes | Me, after approval |
| 7 | Environment variables on the new site (section 3), set **once** as a full set before anyone adds anything by hand | Me (generated secrets) + you (provider keys) |
| 8 | Build with `build:webpack` (Node 22), wait for completion, check runtime logs | Me |
| 9 | SSL: Hostinger issues a free certificate once DNS resolves (minutes up to a few hours). Check `https://os.scapemedia.in` and HSTS | Me |
| 10 | Scheduler: Hostinger cron `*/15 * * * *` → `POST https://os.scapemedia.in/api/cron` with the **production** `CRON_SECRET` | Me |
| 11 | Provider webhooks: add **production** URLs (section 4) in each provider dashboard. Keep the staging ones on test accounts only | You / me where authorised |
| 12 | Smoke tests (section 5) | Me |
| 13 | Take the first production backup and store it off-site | You |

## 3. Production environment variables (names only; values never in Git)

| Variable | Production value |
|---|---|
| `APP_URL` | `https://os.scapemedia.in` |
| `DATABASE_URL` | Prod pooler URL for `growthos_app` (new password) |
| `SESSION_SECRET`, `CRON_SECRET`, `HEALTH_TOKEN`, `OUTBOUND_WEBHOOK_SECRET` | **New** random values (never reuse staging's) |
| `ANTHROPIC_API_KEY` | A separate production key is recommended (separate spend limit) |
| `RAZORPAY_*` | Test keys first; live keys only after D4 |
| `RESEND_*`, `EMAIL_FROM`, `META_*`, `GOOGLE_ADS_*`, `WHATSAPP_*`, `ELEVENLABS_*`, `GOOGLE_SERVICE_ACCOUNT_JSON` | As each integration is verified on staging |

**Rule:** after the first full set, **add new variables in hPanel only** (Settings and redeploy → Save and redeploy). The API call replaces the entire list, so I never use it once you've added keys by hand.

## 4. Webhook URLs for production

| Provider | URL |
|---|---|
| Razorpay | `https://os.scapemedia.in/api/webhooks/razorpay` |
| Resend | `https://os.scapemedia.in/api/webhooks/resend` |
| WhatsApp | `https://os.scapemedia.in/api/webhooks/whatsapp` |
| Meta Lead Ads | `https://os.scapemedia.in/api/webhooks/meta-leads` |
| ElevenLabs | `https://os.scapemedia.in/api/webhooks/voice` |
| Lead forms | `https://os.scapemedia.in/api/webhooks/leads/<client token>` (new per-client tokens in production) |

## 5. Production smoke tests

1. `/api/health` (with token): `ok`, `db: up`, 10+ migrations, `cronStale: false` after 15 minutes.
2. `/login` shows ADMIN LOGIN and CLIENT LOGIN; `/admin/login` and `/client/login` redirect correctly.
3. Super Admin signs in with the **existing** password (restored), sees the dashboard, then signs out.
4. Wrong-portal sign-in rejected; client portal isolation (one client can't see another).
5. Security headers present (HSTS, CSP, X-Frame-Options); no stack traces on error pages.
6. Integration Center: every configured provider shows Connected after its live test. Nothing shows Connected otherwise.
7. Webhooks fail closed without secrets; signature tests pass (as on staging).
8. Backup download works (owner) and restores into a scratch database.
9. Mobile layout: 0 horizontal overflow at 390 px.

## 6. Rollback

| Problem | Rollback |
|---|---|
| Bad build | Redeploy the previous build or commit (ROLLBACK.md). Minutes |
| Site must go offline | Disable the `os.scapemedia.in` website in hPanel. Staging, `crm.scapemedia.in` and `scapemedia.in` are separate sites and unaffected |
| DNS problem | Delete the `os` A/AAAA record (a DNS snapshot is taken before the change). No other record is modified |
| Database problem | Production database untouched by rollback. Restore the last backup into a new project (BACKUP_AND_RECOVERY.md) and switch `DATABASE_URL` |
| Bad migration | Migrations are additive. Restore the pre-migration backup if data were affected |

## 7. What is not changed by this plan
- `scapemedia.in` website and its DNS records other than the new `os` record.
- `crm.scapemedia.in`.
- The staging site and staging database.
- Your Super Admin account: preserved by restore, never reset.
