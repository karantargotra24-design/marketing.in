# Phase 4 handover: ScapeMedia Growth OS

Date: 30 Nov 2026 · Branch `ccr-f9efde9b-s15aac` · Staging: https://engaged-slateblue-quetzal-61.hostingersite.com

## H. Final status: **DATABASE NOT CONNECTED**

- **Built and tested:** the platform is built and passes every test locally, and the latest build is live on Hostinger.
- **The block:** the staging site has no `DATABASE_URL` yet, so live sign-in, owner setup and the live module tests can't run.
- **Why only you can fix it:** the value contains the Supabase database password, which only you can paste into hPanel.
- **Not claimed:** "staging fully verified".

## A. Skills and tools

| | Detail |
|---|---|
| **Skills inspected and used** | **`hostinger:deploy-to-hosting`**: read in full and followed. Archive via `git archive`, TUS upload, settings from the archive, full-set env replace, verifying real page copy, `.hostinger/site.json`. It also caught that Hostinger had stored the failing Turbopack build script as the default; I fixed it to `build:webpack` so an hPanel "Redeploy" won't break. **`security-review`**: run on the Phase 4 commit. Its automated sub-agent stopped on a usage limit, so the same checklist was applied by hand. One Low finding was fixed. |
| Skills considered, not needed | `frontend-design` and `unslop` (the existing design system was reused, no redesign); `code-review` (covered by the security review plus 4 browser suites); `claude-api` (no AI code changed). |
| Tools used | Official **Hostinger REST API** (token stored as an environment network secret; never seen or printed); the official `hostinger-api-mcp` package source, used only to read exact endpoint schemas; **Supabase MCP** (migration, RLS tests on real staging, cleanup of my own placeholder); **Playwright** browser automation (local and live); web search of Hostinger's own help pages; Git. |
| Missing capabilities | The **Hostinger OAuth connector** still refuses its saved sign-in (reconnect in claude.ai). The `plugin:hostinger` server is blocked by this sandbox's network. **No provider credentials** (Anthropic, Meta, Google Ads, Razorpay, Resend, WhatsApp, ElevenLabs). |

## B. Database (`growth-os-staging`, Supabase Mumbai, free)

| Check | Result |
|---|---|
| Migrations | **5/5 applied**, recorded in a locked-down tracking table |
| RLS | **32/32 tables** (catalog suite on real Supabase) |
| Tenant isolation | 6 SQL suites pass locally; on real staging Supabase all 6 have passed (roles + catalog re-run today; the other 4 on 30 Nov) |
| Data | Empty and clean: my placeholder owner was removed so `/setup` is open for you |
| Connection from Hostinger | **Not yet**: `DATABASE_URL` missing (open finding M1) |
| Backup/restore | Drill verified locally in Phase 3 (`scripts/backup.sh`); not yet run against staging (needs the DB password) |

## C. Login

| Item | Status |
|---|---|
| Login URL | `https://engaged-slateblue-quetzal-61.hostingersite.com/login` (live; shows "Missing: DATABASE_URL" until connected) |
| Owner onboarding | `/setup`, one-time, gated by `SETUP_TOKEN` (already set on Hostinger; the key is in your private staging file), locked after first use, unique owner in the DB |
| Five roles | Super Admin, Agency Admin, Agency Team Member, Client Admin, Client Team Member. Enforced in server code **and** RLS. See AUTHENTICATION.md |
| Passwords | scrypt hashing; forced change of temporary passwords; change with current password; admin reset; email reset only when Resend is set (otherwise an honest message) |
| Sessions | HttpOnly/SameSite cookie, Secure over HTTPS, 14-day expiry, fixation-safe, sign out other devices / everywhere, revoked on disable, reset or role change |
| Route protection | **Live:** 19/19 private routes redirect to sign-in; private API returns 401 |

## D. Modules (verified on the production build locally; live verification needs the database)

| Working (local e2e) | Partial: works with fallback, provider needs credentials | Blocked |
|---|---|---|
| Dashboard (real DB metrics), Clients/CRM, Leads (capture, scoring, assignment, duplicates, CSV), Tasks, Content calendar + approvals, Automation Studio (builder, dry run, run log), Reports, Client portal, Settings, Team (5 roles), Integrations Center, System monitoring, Billing (local plans/invoices, manual mark-paid) | AI Center (conversations saved; replies need `ANTHROPIC_API_KEY`), Voice (consent + call records; live calls need ElevenLabs + DLT + legal review), Marketing / Meta Ads / Google Ads (**CSV import works**; API sync needs tokens), WhatsApp and Email (consent, opt-out, logging work; sends need credentials), Razorpay (signed webhooks simulated; live links need test keys) | Every live/staging module test, until `DATABASE_URL` is added |

No fake metrics: every dashboard and report number comes from database queries. Messaging and AI controls show "Credentials required" instead of pretending to work.

## E. Integrations (real-provider tests: **none possible**; no credentials)

| Provider | Implementation | Simulated test | Real test | Status shown in app |
|---|---|---|---|---|
| Anthropic | ✅ | Partial | ❌ | Credentials required |
| WhatsApp | ✅ | ✅ signed webhooks | ❌ | Credentials required |
| Resend | ✅ | ✅ | ❌ | Credentials required |
| Meta Ads | ✅ + CSV | Mapping tests | ❌ | Credentials required |
| Google Ads | ✅ + CSV | Mapping tests | ❌ | Credentials required |
| Razorpay | ✅ | ✅ | ❌ | Credentials required |
| ElevenLabs | ✅ | ✅ | ❌ | Credentials required |

Each card has a live read-only **Test connection** and a **Switch on/off** that every send, sync, call and AI path respects. No real message, payment or call was made.

## E2. Tests: latest run (30 Nov 2026, fresh database, webpack production build)

| Suite | Result |
|---|---|
| Unit | **54/54** |
| RLS (SQL) | **6/6** local; catalog + roles **pass on real staging Supabase** |
| Browser: core flows | **25/25** |
| Browser: Phase 2 (webhooks, consent, billing, security) | **16/16** |
| Browser: dealership pilot | **13/13** |
| Browser: **auth & roles (new)** | **22/22**, 0 skipped |
| TypeScript / ESLint | 0 errors / 0 errors (2 old warnings) |
| `npm audit --omit=dev` | 0 vulnerabilities |
| **Live staging** | Route protection 19/19, API 401, 6/6 security headers, HTTPS, 0 page errors. **All DB-dependent live tests: not run (no database).** |

## F. Security

- **Critical:** 0. **High:** 0.
- **Medium (open):**
  - M1: Hostinger → Supabase connectivity is unverified until `DATABASE_URL` is set.
  - M2: Hostinger limits are not yet observed under load.
- **Low (open):**
  - In-memory rate limits.
  - Inline-style CSP.
  - No staff 2FA (mitigated).
  - Global job logs.
  - AI prompt-injection risk limited to text.
- **Fixed this phase (Low):** CSV export was reachable before the forced password change.

Details: SECURITY_AUDIT.md.

## F2. Deployment and hosting

| Item | Status |
|---|---|
| Host | Hostinger "Unlimited Web Hosting", Node.js website, **Node 22**, Next.js standalone via `build:webpack` (Turbopack's CSS worker is killed on shared hosting) |
| URL | Temporary `engaged-slateblue-quetzal-61.hostingersite.com` (no DNS change) |
| HTTPS | ✅ with HSTS, CSP, frame, nosniff, referrer and permissions headers |
| Permanent domain | **`crm.scapemedia.in` is a live, separate CRM**, so it must not be used. Recommended: **`growth.scapemedia.in`** (free; needs your approval) |
| Database health | `/api/health` → 503 "not configured" (honest) |
| **Subscription** | **Non-renewing, expires 13 Dec 2026.** Hostinger: sites go offline at expiry; reactivation within 30 days restores them; after 30 days the plan and backups are deleted; email isn't restored by reactivation. Renewing on 30 Dec means about 17 days offline for all sites. Download hPanel backups before 13 Dec. See HOSTINGER_ACCOUNT_AUDIT.md §9 |

## G. Screenshots (real app, `docs/screenshots/`)

| Requested | Screenshot |
|---|---|
| Login | `40-login.png`, mobile `46-mobile-login.png` |
| Owner onboarding | `41-owner-setup.png`, `43-forced-password-change.png` |
| Owner dashboard | `42-owner-dashboard.png`, `01-dashboard.png` |
| CRM | `05-client-settings.png`, `03-pipeline-board.png` |
| Leads | `02-leads-table.png`, `04-lead-detail.png` |
| AI Intelligence | `09-ai-center.png` |
| Marketing | `07-marketing.png` |
| Automations | `10-automation-builder.png`, `11-automation-run-log.png` |
| Integrations | `45-integrations-control-center.png` |
| Client portal | `16-client-portal.png`, `32-pilot-client-portal.png` |
| Reports | `14-client-report.png`, `31-pilot-report.png` |
| Mobile | `47-mobile-dashboard.png`, `17-mobile-dashboard.png` |

All are from the local production build with test data. Live screenshots of signed-in pages need the database first.

## What you need to do

1. **Supabase:** `growth-os-staging` → Connect → **Transaction pooler** (port 6543) → copy the URI and put in the DB password.
2. **hPanel:** Websites → `engaged-slateblue-quetzal-61.hostingersite.com` → Node.js → Environment variables → add `DATABASE_URL`, keep the other 5, save, then Redeploy (it now uses `build:webpack`).
3. Tell me **"check"**. I'll verify `db: up`, run the live suites (after creating a test owner, I'll remove all test data so setup reopens for you), then you create your Super Admin at `/setup`.
4. **Decide:** hosting renewal timing; approve `growth.scapemedia.in`.
