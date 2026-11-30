# Deploying ScapeMedia Growth OS to `os.scapemedia.in`

Status: **ready to deploy, not deployed.** No DNS record, hosting setting or production database was changed. Everything below that touches live systems needs your go-ahead.

## 1. What I found (read-only checks, 29 Nov 2026)

| Item | Finding |
|---|---|
| DNS for `scapemedia.in` | Hostinger nameservers (`pixel/byte.dns-parking.com`). Records are managed in hPanel → Domains → DNS. |
| `scapemedia.in` | Hostinger shared hosting (LiteSpeed), static site. **Untouched.** |
| `crm.scapemedia.in` | **Already exists**: a separate "ScapeMedia CRM — Conversational Marketing OS" app in `public_html/crm` on the same Hostinger plan. **Untouched.** Growth OS covers the same ground, so decide which one is the system of record before launch (two CRMs means split leads). |
| `os.scapemedia.in` | Free, no DNS record yet. |
| Hostinger plan | One order, plan code `hostinger_unlimited_v6`, active. Hostinger runs Node.js apps on **Business** web hosting and **Cloud** plans only. This code usually means the Premium tier, which can't run Node.js. Confirm in hPanel → Hosting → Plan. |
| Database | Supabase project `marketing-os` (Mumbai, ap-south-1) is **paused**. |

## 2. Hosting options compared

| | Hostinger Business/Cloud (Node.js app) | Netlify (already connected to this workspace) | Vercel |
|---|---|---|---|
| Runs this app (Next.js 16 server, server actions, API routes) | Yes (`npm run build` + `npm start`) | Yes (Next.js runtime, serverless functions) | Yes (native) |
| Needs a plan change | **Yes**, unless you're already on Business or Cloud | No (free tier to start) | No (Hobby is non-commercial; Pro for business use) |
| Long-lived DB pool | Yes | Per function (use the Supabase **pooler**, already configured) | Per function (pooler) |
| In-memory rate limits | Work (one process) | Per instance (weaker) | Per instance (weaker) |
| Scheduler | hPanel cron → `curl` | Netlify Scheduled Functions or cron-job.org | Vercel Cron or cron-job.org |
| DNS | Automatic (same account) | `CNAME os → <site>.netlify.app` | `CNAME os → cname.vercel-dns.com` |

**Recommendation:**
- Use Hostinger Business/Cloud if you're on it or willing to upgrade (around ₹200–350/month): one vendor, one process, so the rate limits work as designed.
- Otherwise use Netlify: no extra cost, and the Netlify connector is already set up for you.

**Database:** Supabase `marketing-os` either way.

## 3. Production environment

- Set every variable from `.env.example` in the host's settings, never in files.
- **Required:** `DATABASE_URL` (Supabase transaction pooler, port 6543), `SESSION_SECRET`, `APP_URL=https://os.scapemedia.in`, `CRON_SECRET`, `HEALTH_TOKEN`.
- The app **refuses to start** if `SESSION_SECRET` looks like a development value or `APP_URL` isn't https. Never set `ALLOW_INSECURE_LOCAL` in production.
- Integration variables are optional. Each feature shows "Requires API credentials" until its keys are set and a live test passes.

## 4. Deployment procedure

1. **Database**
   1. Resume `marketing-os` in Supabase.
   2. Take a backup first: `DATABASE_URL=<direct 5432 URL> scripts/backup.sh`.
   3. `DATABASE_URL=<pooler URL> npm run db:migrate`. Migrations are additive only: they create schema `agency` and never touch `public`, which holds the Academy tables. Phase 1 is detected if it already exists.
   4. `npm run db:bootstrap -- --email <you> --password '<16+ chars>' --name "Karan Targotra" --agency ScapeMedia`
   5. **Never** run `db:local` / the shim against Supabase. The script refuses supabase URLs.
2. **App:** create the site, connect the GitHub repo `marketing.in` (branch to be chosen; merge this branch first), build `npm ci && npm run build`, start `npm start`, Node 20+.
3. **Environment:** add the variables from section 3.
4. **DNS (needs your approval):** add the `os` record shown in section 2. Then enable SSL for `os.scapemedia.in`.
5. **Scheduler:** `POST https://os.scapemedia.in/api/cron` with `Authorization: Bearer <CRON_SECRET>`, every 15 minutes.
6. **Provider webhooks** (each fails closed with 503 until its secret is set):
   - **WhatsApp:** Meta App → WhatsApp → Configuration. Callback `https://os.scapemedia.in/api/webhooks/whatsapp`, verify token = `WHATSAPP_VERIFY_TOKEN`, subscribe to `messages`.
   - **Resend:** `/api/webhooks/resend`, events `email.*`.
   - **Razorpay:** `/api/webhooks/razorpay`, events `subscription.*`, `payment_link.*`, `payment.failed`. Test mode first.
   - **ElevenLabs:** post-call webhook `/api/webhooks/voice`.
7. **Smoke test:**
   - `curl https://os.scapemedia.in/api/health` → `{"ok":true,"db":"up"}`.
   - With `Authorization: Bearer <HEALTH_TOKEN>`: migrations = 3, `cronStale` false.
   - Sign in, then Settings → System, then Integrations → "Test connection" for each configured provider.
   - Post one test lead to a client webhook.

## 5. Rollback plan

| Failure | Action |
|---|---|
| Bad app release | Redeploy the previous commit. Hostinger: Git deploy of the previous SHA; Netlify/Vercel: "Publish previous deploy" (instant). The schema is backward compatible: migrations only add tables and columns. |
| Bad migration | Migrations run in a transaction, so a failure applies nothing. If a bad one was applied: restore the pre-migration `scripts/backup.sh` dump into a new database, then point `DATABASE_URL` at it. Or use Supabase point-in-time recovery (paid plan). |
| Integration misbehaving (e.g. wrong WhatsApp sends) | Remove its env vars and redeploy. The feature drops to "skipped" without code changes. Disable the related automations in Automation Studio. |
| Compromised secret | Rotate it at the provider, update the env var, redeploy. For `SESSION_SECRET`: also run `delete from agency.sessions;` to sign everyone out. |
| DNS issue | Remove the `os` record. `scapemedia.in` and `crm.scapemedia.in` are unaffected. |

## 6. Monitoring checklist

- [ ] Uptime monitor (UptimeRobot / Better Stack, free) on `GET /api/health` with the `HEALTH_TOKEN` header, every 5 minutes. It returns 503 if the DB is down or the scheduler hasn't run for 45 minutes.
- [ ] Settings → System (owner) weekly: scheduler runs, error log, AI usage and errors, WhatsApp/email delivery outcomes, ad sync runs.
- [ ] Host logs: the app writes JSON lines (`level`, `msg`, `source`), with secrets redacted by key name.
- [ ] Automation Studio → Run log: check failed and partial runs.
- [ ] Supabase dashboard: DB size, connection count, slow queries.
- [ ] Monthly: `npm audit --omit=dev`, plus rotating the `CRON_SECRET` and `HEALTH_TOKEN` tokens.

## 7. Backup strategy

- **Daily logical backup:** `scripts/backup.sh` (schema `agency` + migration log, `pg_dump` custom format, integrity-checked, 14-day retention, `chmod 600`).
  - Run it from a trusted machine or a CI job, and keep a copy off-site (e.g. Google Drive).
  - Verified here: backup → restore into an empty database → row counts matched for every table checked.
- **Supabase:** daily backups and point-in-time recovery come with paid plans. On the free tier, the script is your only backup.
- **Before every migration:** a manual `scripts/backup.sh`.
- **Quarterly restore drill:** restore the latest dump into a scratch database and run `npm run test:rls` against it.
