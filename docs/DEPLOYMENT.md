# Deploying ScapeMedia Growth OS to a subdomain

Status: **ready to deploy, not deployed.** No DNS, hosting or production database was changed.

## What it needs

| Piece | Requirement | Notes |
|---|---|---|
| App server | Node.js 20+ running `next start` | Not static hosting. The current `scapemedia.in` site is a static upload on Hostinger and stays untouched. |
| Database | PostgreSQL 15+ | Recommended: your existing Supabase project **marketing-os** (ap-south-1, Mumbai). It is **paused** today and needs resuming in the Supabase dashboard. |
| Scheduler | Something that POSTs `/api/cron` every 15 min | Free: cron-job.org, Hostinger cron, or a GitHub Action. |
| Subdomain | e.g. `os.scapemedia.in` | One DNS record, set by you. |

## Recommended setup: Hostinger Node.js app + Supabase

Use Vercel or Netlify instead if your Hostinger plan has no Node.js apps (only Business and Cloud plans include them).

1. **Database (Supabase)**
   1. Resume the `marketing-os` project in Supabase.
   2. Copy Project Settings → Database → Connection string → **Transaction pooler** (port 6543). This becomes `DATABASE_URL`.
   3. From your laptop: `DATABASE_URL="…" npm run db:migrate`.
      - Applies the two migrations in `supabase/migrations/`.
      - Safe if Phase 1 was applied before: the script detects it.
      - **Never** run `db:local` / the shim against Supabase. The script refuses supabase.co URLs.
   4. Create your owner login: `DATABASE_URL="…" npm run db:bootstrap -- --email you@scapemedia.in --password '<10+ chars>' --name "Karan Targotra" --agency ScapeMedia`
2. **App (Hostinger hPanel)**
   1. Websites → Add website → Node.js app, domain `os.scapemedia.in`. Deploy from the GitHub repo `marketing.in`.
   2. Build `npm ci && npm run build`. Start `npm start`. Node 20+.
   3. Environment variables (full list in `.env.example`): `DATABASE_URL`, `SESSION_SECRET` (32+ random chars), `APP_URL=https://os.scapemedia.in`, `CRON_SECRET`. Optional: `ANTHROPIC_API_KEY` and the other integration keys.
3. **DNS**
   - If the subdomain is created inside Hostinger, hPanel adds the record itself.
   - On Vercel/Netlify: add `CNAME os → <the host's target>` in Hostinger DNS.
   - SSL: issue the free certificate for `os.scapemedia.in`. The app sets HSTS and secure cookies once `APP_URL` starts with `https://`.
4. **Scheduler:** create a job that runs `POST https://os.scapemedia.in/api/cron` with header `Authorization: Bearer <CRON_SECRET>` every 15 minutes.
5. **Smoke test:**
   - `GET /api/health` → `{"ok":true,"db":"up"}`.
   - Sign in, create a client, then POST a test lead to its webhook URL.
   - Optional full run: `BASE_URL=https://os.scapemedia.in OWNER_EMAIL=… OWNER_PASSWORD=… npm run test:e2e`. It creates records labelled "(test)"; delete them afterwards.

## Before going live

- [ ] Resume Supabase, run migrations, bootstrap owner
- [ ] Set the 4 required env vars on the host; `SESSION_SECRET` must be unique to production
- [ ] HTTPS working on the subdomain
- [ ] Cron job created
- [ ] Add `ANTHROPIC_API_KEY` to switch on AI agents (optional)
- [ ] WhatsApp Cloud API: needs business verification and approved templates (takes days)

## Operational notes

- **Rate limits** (login 8 failures per 10 min, webhook 60/min per client, AI 20/min per user) are kept in memory per server instance. On several instances, move them to a shared store such as Postgres or Upstash.
- **Automations run inside the request** that triggers them; webhook and AI steps have timeouts. At high volume, move them to a queue (see the report's next phase).
- **Backups:** Supabase daily backups are available on paid plans. On the free tier, schedule `pg_dump`.
- **Local development:** `pg_createcluster`/Docker Postgres, then `npm run db:local`, `npm run db:bootstrap -- …`, then `npm run dev`.
