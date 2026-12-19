# ScapeMedia OS — Final Handover

_Last updated: 19 Dec 2026_

## Where it is

| What | URL |
|---|---|
| Live app | https://scapemedia-os.netlify.app |
| Super Admin login | https://scapemedia-os.netlify.app/login/admin |
| Client portal login | https://scapemedia-os.netlify.app/login/client |
| Health check | https://scapemedia-os.netlify.app/api/health |
| Intended domain | https://os.scapemedia.in. The DNS CNAME is not set yet. |

- Hosting is Netlify (Free plan).
- The database is Supabase Postgres (Mumbai).
- Email goes out through Hostinger SMTP.

## Current state (19 Dec)

**Live site:** healthy on the previous deploy. Both logins return 200 and the database is up. These headers are set: HSTS, CSP (nonce), X-Frame-Options DENY, nosniff, Referrer-Policy and Permissions-Policy.

**Database:**
- The WhatsApp migration has been applied. There are now 12 migrations, 96 RLS policies, and every app table has RLS.
- Before applying it, I made an in-database snapshot (`backup_pre_whatsapp_20261219`): 36 tables, 2,878 rows, with checksums verified.
- After the migration, all existing tables still checksum-identical to the snapshot.
- Rollback script: `supabase/rollback/20261208000001_whatsapp_inbox.down.sql`. It was tested locally: down, then up again.
- Restore test (19 Dec): the snapshot was restored into an isolated schema built from the live table definitions.
  - 36 tables and 2,878 rows loaded, and every constraint passed.
  - 33 tables are identical to live. The other 3 differ only by changes made after the snapshot: 2 new cron job runs and 1 password-reset request (its audit entry and its token on the login).
  - The test schema was then dropped.

**Ready-to-deploy build:**
- This is the `ccr-f9efde9b-s15aac` branch, WhatsApp included.
- Tests: 170/170 unit, 81/81 end-to-end steps, TypeScript and lint clean.
- It adds:
  - an hourly scheduler (was every 15 min)
  - a block on Netlify AI Gateway credentials
  - a daily AI cap per agency (`AI_DAILY_LIMIT`, default 200)
  - a fallback to a lighter free model when Groq rate-limits

**Deploy blocked:** Netlify skipped it with "account credit usage exceeded". Free-plan credits are a hard limit, and Netlify pauses the team's projects (including www.scapemedia.in) until the next billing cycle.

## Usage and cost

These figures come from Netlify observability and the job log.

| | Live build (now) | Ready build |
|---|---|---|
| Cron calls | ~10/hour (Netlify cuts each at 15 s and retries) | 1/hour, scheduler stops waiting at 12 s, no retries |
| Estimated compute | ~14–20 credits/day | ~2 credits/day |
| Free allowance | 300 credits/month | 300 credits/month |

The credit figures are estimates: measured durations × 1 GB function memory × 10 credits/GB-hour.

- One production deploy costs 15 credits.
- AI Gateway billed invocations: 0. The live build still sends a no-token Claude model lookup to the gateway on each cron run. The ready build removes it.

**Monthly operating cost:**

| Item | Cost |
|---|---|
| Netlify | ₹0 now (Free plan; deploys blocked). Personal plan: $9/month (about ₹780). |
| Supabase | ₹0 (Free plan). The hourly scheduler keeps it active. |
| Groq AI | ₹0 (free tier) |
| GitHub | ₹0 |
| Hostinger Business Email | ₹5,940/year (about ₹495/month). Existing plan, used for SMTP. |

Hostinger web hosting (₹799/month) was cancelled and expired on 13 Dec, so it isn't available for the app.

**Hosting options:**
- **Netlify Free:** wait for the credit reset, then deploy once. Your team was created on 28 Aug, so the reset is probably the 28th, but check it in Netlify.
- **Netlify Personal:** $9/month for 1,000 credits, with optional auto-recharge. Deploy is possible immediately.
- **Vercel Hobby:** free, but for non-commercial use only. Not suitable for an agency tool.
- **Cloudflare Workers (free):** would mean re-platforming the app. Not worth it now.

## Integrations

| Integration | Status |
|---|---|
| Supabase | Connected and verified |
| SMTP email | Connected (health "email: ok") |
| GitHub | Repo connected. Visibility is still **public**: settings changes are blocked from here, so switch it yourself. |
| WhatsApp | Database is ready. Needs the Meta app credentials in Netlify env. Starts in test mode; automated messages stay off until you approve. |
| AI agents (Groq) | Need `FREE_AI_API_KEY`. Claude stays switched off. |
| Meta Ads, Meta Lead Ads, Google Ads, GA4, Razorpay (test), ElevenLabs | Built and tested. Each needs its own credentials in Netlify env. |

## Security

- Full git history scan: no real credentials ever committed.
- Supabase security advisor: no errors.
- Role and tenant isolation are covered by the e2e suites (all passing).

## Your actions

1. **Netlify billing:** choose between upgrading to Personal ($9/month) and waiting for the credit reset. I deploy the ready build right after.
2. **Netlify → Team settings:** turn off AI Features.
3. **GitHub:** go to the repo's Settings → Danger zone and change visibility to Private. Nothing depends on it being public.
4. **GoDaddy DNS:** add a CNAME `os` → `scapemedia-os.netlify.app`, then add `os.scapemedia.in` in Netlify → Domain management. Don't touch the other records.
5. **Netlify env vars**, before the next deploy:
   - `FREE_AI_API_KEY`: a free key from console.groq.com
   - WhatsApp credentials (see `docs/WHATSAPP_SETUP.md`)
   - any other integration keys you want live
6. **Backup check:** log in → Settings → System → download the latest backup.

## Rollback

- **App:** Netlify → Deploys → pick an earlier deploy → "Publish deploy".
- **Database:**
  - Run the rollback script above.
  - Untouched snapshot: schema `backup_pre_whatsapp_20261219`.
  - The Claude provider toggle is reversible from Integrations.
