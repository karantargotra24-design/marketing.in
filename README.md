# ScapeMedia Growth OS

One platform for the agency, the team and every client: multi-client CRM, lead scoring, pipeline boards, AI agents, voice-agent design and call log, campaign analytics, content approvals, an automation studio, an honest integration center, and white-label client reports.

- **Reports:** [Phase 1 build](docs/GROWTH_OS_REPORT.md) · [Phase 2 production readiness](docs/PHASE2_PRODUCTION_REPORT.md)
- **Deploy:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **Screenshots:** [docs/screenshots](docs/screenshots)

## Run locally
1. Node.js 20+ and PostgreSQL 15+ (local install or Docker).
2. `npm install`
3. `cp .env.example .env.local`, then set `DATABASE_URL`, `SESSION_SECRET`, `APP_URL`, `CRON_SECRET`.
4. `npm run db:local`
   - Local Postgres only: installs the Supabase auth shim, then runs the migrations.
   - Against Supabase, use `npm run db:migrate` instead.
5. `npm run db:bootstrap -- --email you@scapemedia.in --password '<10+ chars>' --name "Your Name" --agency ScapeMedia`
6. `npm run dev`, then open http://localhost:3000.

## Commands
| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Develop / production build / serve |
| `npm test` | Unit tests |
| `npm run test:rls` | Database tenant-isolation tests (rolled back) |
| `npm run test:e2e:phase2` | Signed-webhook / billing / security e2e (needs `DATABASE_URL` + test secrets in `.env.local`) |
| `scripts/backup.sh` | Daily logical backup with integrity check (see docs/DEPLOYMENT.md) |
| `npm run test:e2e` | Browser end-to-end test (needs `BASE_URL`, `OWNER_EMAIL`, `OWNER_PASSWORD`; creates "(test)" records) |
| `npm run lint` / `typecheck` | Code checks |

## Folder map
- `src/app`: pages, server actions, API routes (`api/webhooks/leads/[token]`, `api/cron`, `api/leads/export`, `api/health`)
- `src/ui`: components
- `src/services`: business rules
- `src/db`: SQL (RLS-scoped)
- `src/integrations`: Anthropic, WhatsApp, Resend, webhooks
- `supabase/migrations`, `supabase/tests`: schema and RLS tests
- `tests/e2e`: browser test

Secrets go in server environment variables only (`.env.local` is git-ignored).
