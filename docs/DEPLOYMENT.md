# Deploying ScapeMedia Growth OS on Hostinger (`growth.scapemedia.in` recommended; `crm.scapemedia.in` is taken by the existing CRM)

**Hosting policy: Hostinger only.**

**Status (30 Nov, Phase 5): staging deployed and connected.** `https://engaged-slateblue-quetzal-61.hostingersite.com`: health `ok`, database `up`, 7 migrations, scheduler every 15 min. Production is not deployed. Earlier status: **not deployed.** No DNS, hosting, purchase, Supabase or production-data change has been made. Every live step below needs your explicit approval (see PRODUCTION_LAUNCH_CHECKLIST.md).

## 1. Architecture (accurate)

- **App:** **Next.js 16 on Node.js 22.** Server actions and route handlers are the backend; there is **no separate Express server**. It builds to Next's **standalone** output (`.next/standalone/server.js`), one Node process. That's the mode Hostinger's Node.js hosting runs Next.js apps in.
- **Database:** PostgreSQL, intended to be Supabase `marketing-os` (Mumbai, Postgres 17, **currently paused**). The app connects over the Postgres protocol (pooler port 6543).
- **Scheduler:** an external HTTP call to `POST /api/cron` every 15 minutes (Hostinger cron job running `curl`), because Hostinger has no background workers. Each run is time-budgeted to about 90 seconds (Hostinger stops requests at 120 seconds) and resumes unfinished work on the next run.

## 2. Hostinger findings

| Item | Verified how | Result |
|---|---|---|
| Current plan | Hostinger API, read-only, 29 Nov | Order `1010345655`, plan code **`hostinger_unlimited_v6`**, active |
| What "Unlimited" is | Hostinger support pages via search, 30 Nov | **Unlimited = the renamed Business plan** (since July 2026): 3 GB RAM, 2 CPU cores, 50 GB storage. **Node.js websites included** (not on Single/Premium). |
| Node.js versions | Hostinger docs (via search) | 18, 20, **22**, 24 |
| Next.js | Hostinger docs (via search) | Supported; server mode, standalone output |
| Env vars | Hostinger docs (via search) | Set in hPanel per app; injected at build and run time; persist across deploys; changes need a redeploy |
| Limits | Hostinger docs (via search) | One long-running process per site; plan-wide memory and process limits shared by all sites; **120 s request limit**; **no inbound WebSockets, no background workers** (this app needs neither) |
| Existing sites | Hostinger API | `scapemedia.in` (static) and `crm.scapemedia.in` (PHP app in `public_html/crm`). **Both stay untouched.** |
| DNS | Public DNS | Hostinger nameservers; `os.scapemedia.in` free |

**Conclusion:**
- **No upgrade appears necessary**, and **no purchase is needed** if this is confirmed.
- **Still unverified (needs your hPanel access):**
  - The exact limits shown on *your* account.
  - That Node.js apps are offered on *this* order, since Hostinger says existing Business customers keep their old limits.
  - **Outbound database ports from Hostinger to Supabase.**
- **Why unverified:** the Hostinger connector needs you to re-authorise it in claude.ai connector settings, and Hostinger's docs and pricing pages are blocked from this environment.

**If Node.js turns out not to be available on this order**, the minimum fit is the current **Business/Unlimited** web hosting tier, or a **Cloud Startup** plan if you want headroom. Check the exact ₹ price in hPanel before buying (third-party listings quote intro prices around ₹199–249/month, with higher renewal rates). **Don't buy anything until we've confirmed it's needed.**

**Update, 30 Nov (live Hostinger API, read-only):**
- **Node.js is confirmed on this order.** A Node 22 archive-deployed app already runs on it.
- The hosting subscription is **non-renewing and expires on 13 Dec 2026**.
- Hostinger databases are MySQL only, so the Growth OS stays on Supabase Postgres.

See [HOSTINGER_ACCOUNT_AUDIT.md](HOSTINGER_ACCOUNT_AUDIT.md).

## 3. Environment variables (only those the code reads)

- **Set in:** hPanel → Websites → os.scapemedia.in → Node.js → Environment variables.
- **Never** put them in Git or chat.

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV` | Set by Hostinger (`production`) | |
| `DATABASE_URL` | ✅ | Supabase **transaction pooler**, least-privilege app login (`supabase/roles/growthos_app.sql`): `postgresql://growthos_app.<ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require`. Staging's project is on the **aws-0** cluster (aws-1 answers "tenant not found"). |
| `TRUSTED_PROXY_HOPS` | Optional | Default 1: client IP = last `X-Forwarded-For` entry (Hostinger CDN). Never trust the first entry (client-controlled). |
| `DATABASE_CONNECT_TIMEOUT` | Optional | Seconds, default 10 |
| `SESSION_SECRET` | ✅ | 32+ random characters; the app refuses dev-looking values |
| `APP_URL` | ✅ | `https://os.scapemedia.in` (must be https) |
| `CRON_SECRET` | ✅ | 16+ characters |
| `HEALTH_TOKEN` | Recommended | Detailed `/api/health` for uptime monitoring |
| `SETUP_TOKEN` | Only for first setup | 24+ random characters. Opens `/setup` until the first Super Admin exists, then it is ignored; remove it afterwards. See AUTHENTICATION.md |
| `ANTHROPIC_API_KEY` | Optional | AI agents |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `META_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_INBOUND_CLIENT_ID` | Optional | The code reads `WHATSAPP_TOKEN` (not `WHATSAPP_ACCESS_TOKEN`) |
| `META_ACCESS_TOKEN` (+ optional `META_GRAPH_BASE`) | Optional | Ads sync |
| `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID`, `GOOGLE_ADS_API_VERSION` | Optional | |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Optional | `rzp_test_` first |
| `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`, `OUTBOUND_WEBHOOK_SECRET` | Optional | |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_PHONE_NUMBER_ID`, `ELEVENLABS_WEBHOOK_SECRET`, `VOICE_CALL_HOURS` | Optional | Only after legal review |
| `DATABASE_POOL_MAX` | Optional | Default 8 |

**Never set `ALLOW_INSECURE_LOCAL` in production.**

## 4. Deployment procedure (each live step needs your approval)

1. **Staging check first (Gate 2/6):**
   - Create `staging-os.scapemedia.in` as a Hostinger Node.js app from this branch.
   - Database: Supabase project **`growth-os-staging`** (free, Mumbai). It is already migrated, RLS-tested (5/5) and seeded with a staging owner.
   - Confirm `/api/health` returns `db: up`. This proves outbound DB connectivity (open finding M1).
   - Run the 3 e2e suites against it.
2. **Database:**
   1. Resume `marketing-os`.
   2. `scripts/backup.sh` (direct 5432 URL), then confirm the dump file is readable.
   3. `npm run db:migrate` (4 additive migrations; touches only schema `agency`).
   4. `npm run test:rls` against it.
   5. `npm run db:bootstrap` for your owner login.
   6. Do **not** expose `agency` in Supabase's Data API.
3. **App:**
   1. hPanel → Websites → Add website → **Node.js app**, domain `os.scapemedia.in`.
   2. Source: GitHub repo `marketing.in`, branch to be agreed (merge this branch first).
   3. Node **22**, app type Next.js, build script **`build:webpack`**. Hostinger then publishes the standalone server itself.
      - Don't use the default Turbopack `build` on Hostinger: its PostCSS worker is killed on shared hosting. This was seen on staging on 30 Nov.
      - The webpack build passes the same 25/16/13 browser suites.
4. **Environment variables:** add the variables from section 3, then redeploy.
5. **Domain and SSL:**
   - Creating the subdomain website in hPanel adds the DNS record within the same account.
   - Enable SSL and **Force HTTPS**.
   - No change to `scapemedia.in` or `crm.scapemedia.in`.
6. **Scheduler:** hPanel → Advanced → Cron Jobs, every 15 minutes:
   `curl -fsS -X POST -H "Authorization: Bearer <CRON_SECRET>" https://os.scapemedia.in/api/cron`
7. **Provider webhooks:** follow INTEGRATION_STATUS.md, one provider at a time.
8. **Verify (Gate 8):**
   - Health, then sign-in.
   - Settings → System: database, scheduler OK, no errors.
   - Run the dealership pilot with test data, then switch to the real dealership.

## 5. Monitoring

- **Uptime check:** Hostinger's or any monitor on `GET /api/health` with `Authorization: Bearer <HEALTH_TOKEN>`. It returns 503 if the DB is down or the scheduler is stale for more than 45 minutes.
- **Settings → System** (owner) shows real records only:
  - database latency and migrations,
  - last scheduler runs,
  - error log,
  - AI usage,
  - WhatsApp/email delivery,
  - ad sync runs,
  - payment webhooks (30 days),
  - last verified backup.
- **Logs:** hPanel → Node.js app → logs. The app writes JSON lines with secrets redacted.

## 6. Backups

- **What:** `scripts/backup.sh`, daily. Integrity-checked; records the run in `job_runs`, shown on the System page; 14-day retention.
- **Where it runs:** Hostinger shared hosting can't be assumed to have a `pg_dump` that matches Postgres 17, so run it from a trusted machine with PostgreSQL 17 client tools.
- **Supabase's own option:** daily backups and optional point-in-time recovery come with Supabase's paid plan (a database-vendor feature, not hosting).
- **Restore drill:** verified locally (row counts matched). Repeat it quarterly.

**Rollback:** see ROLLBACK.md.

## 7. Hostinger runtime notes (observed on staging, 30 Nov)

- **Runner:** the app runs under LiteSpeed's Node runner (`lsnode`). It **exits after 5 idle minutes** and cold-starts on the next request. The 15-minute cron and normal traffic wake it. In-memory rate limits reset on such a restart.
- **Static files:** `/_next/static` is served by Hostinger's web server, which returns 404 for `%5B`/`%5D`. The webpack config writes client chunks without brackets, and `scripts/check-static-paths.mjs` fails the build if any reappear.
- **Redirect warning:** server-action redirects log `failed to get redirect response: fetch failed`. Next tries to pre-render the target through its own origin, which `lsnode` doesn't expose, then falls back to a normal browser redirect. It's harmless: all live suites pass through it.
- **CDN:** responses come through Hostinger's CDN (`server: hcdn`) from changing edge nodes. Dynamic pages are not cached (`x-hcdn-cache-status: DYNAMIC`).
- **Database egress:** Hostinger → Supabase pooler port 6543 works (verified).
