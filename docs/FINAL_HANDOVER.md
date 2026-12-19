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

- Hosting is Netlify, on the Free plan.
- The database is Supabase Postgres, in the Mumbai region.
- Email goes out through Hostinger SMTP.

## Verified live (production)

- `/api/health` returns 200. The database is up with about 210 ms latency, all 11 migrations are applied, and the scheduler is not stale.
- Routing works:
  - `/` redirects to `/login`.
  - `/dashboard` sends you to the admin login when you are signed out.
  - Both login pages return 200.
- These security headers are present: HSTS (preload), CSP with a nonce, X-Frame-Options DENY, nosniff, Referrer-Policy and Permissions-Policy.
- Scheduled backups run. The first Netlify Blobs backup was written at 02:00 UTC on 19 Dec (about 20 KB, job status SUCCESS).
- The only browser console error comes from Netlify's own HUD script, which our CSP blocks. It does no harm.

## Tests

The tests ran on a production-identical build against a local database with test data:

| Suite | Steps passed |
|---|---|
| Core e2e | 25 / 25 |
| Phase 2 e2e | 16 / 16 |
| Pilot e2e | 13 / 13 |
| Auth e2e | 27 / 27 |
| Unit tests | 162 / 162 (main), 152 / 152 (production branch) |
| TypeScript | clean |

## Module status

**Working** (covered by e2e tests):
- Dashboard
- Clients
- Leads: table, board, detail and scoring
- Tasks
- Calendar and appointments
- Lead forms and their hosted pages
- Inbound lead webhook
- CSV import and export
- Automations: builder and run log
- Campaigns (manual entry or CSV)
- Reports, including the client report PDF
- Client portal: overview, content approvals and billing view
- Super Admin: plan builder, per-client plan and access, entitlements
- Auth: owner setup, forced password change, logout-all, roles
- Settings and system monitoring
- Integrations center
- Content calendar
- Email via SMTP
- Backups

**Built, but waiting on credentials:**
- Meta Ads and Google Ads sync
- Meta Lead Ads
- GA4
- Razorpay (test mode)
- ElevenLabs voice

**AI agents:** these need a free AI key (FREE_AI_API_KEY, e.g. Groq). The paid Claude provider is switched off.

**WhatsApp:** built and tested on staging. It is not in production, because its database migration has not been approved.

## Cost controls (₹0 policy)

- **Netlify AI Gateway:** Netlify injects AI credentials automatically.
  - The app now ignores them unless `ALLOW_NETLIFY_AI_GATEWAY=1` is set.
  - Until that code is deployed, the Claude provider stays switched off in the database. This is reversible from Integrations.
- **Scheduler:**
  - It now runs hourly instead of every 15 minutes, which keeps function compute inside the Free allowance.
  - Each run stops waiting after 12 s, so Netlify no longer retries it.

## Critical issue

The Netlify Free team's credits are used up:
- The latest deploy was skipped with "account credit usage exceeded". The live site still runs the previous deploy.
- If the team's credit use goes over the limit, Netlify can pause every site on the team until the cycle resets. That includes www.scapemedia.in.
- The fixes are committed and ready. They are not deployed.

## Your actions

1. **Netlify → Usage & billing:** check the credits and the reset date. Then decide whether to wait for the reset or upgrade. Spending is your call.
2. **Netlify → Team settings:** turn off AI Features, so the AI Gateway can never bill.
3. **Check a backup:** log in as Super Admin, go to Settings → System, and download the latest backup to confirm it opens.
4. **Domain:** in GoDaddy, add a CNAME `os` → `scapemedia-os.netlify.app`. Then add `os.scapemedia.in` under the Netlify site's Domain settings.
5. **Optional:**
   - Add a free Groq key as `FREE_AI_API_KEY`.
   - Approve the WhatsApp production migration.
   - Make the GitHub repo private.

## Rollback

- **App:** in Netlify → Deploys, open an earlier deploy and choose "Publish deploy".
- **Database:** nothing was migrated or deleted. The only change is the Claude provider toggle, which you can switch back on from Settings → Integrations.
