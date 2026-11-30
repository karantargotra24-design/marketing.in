# Phase 6: live acceptance report

**Date:** 30 Nov 2026 · **Branch:** `ccr-f9efde9b-s15aac` · **Deployed app:** `a601534` (identical app code to HEAD) · **Staging:** https://engaged-slateblue-quetzal-61.hostingersite.com

**Final status: CONDITIONALLY READY.** Details and conditions in PRODUCTION_READINESS_CHECKLIST.md.

## 1. Executive summary

**Verified live:**
- Authentication for all five roles, both login portals, sessions, security probes, the core CRM workflows (25/25), RLS on the real database, health, SSL and performance.

**How the live tests were run (with your approval):**
- They ran in an **isolated temporary test workspace** with its own test Super Admin, which was **deleted afterwards**.
- **Your workspace and `admin@scapemedia.in` were never used or changed.**

**Not met or blocked:**
- Phase 2 and the dealership pilot are **blocked live**: they need direct Postgres access, and you declined the broad Supabase token. They pass locally.
- **No database backup exists yet** (the free Supabase plan has none).

**Code changes this phase:** tests and documentation only. **No defects needed fixing.** The deployed app was already current.

## 2. Actual deployment state (verified)

| Item | Value | How verified |
|---|---|---|
| Git | `ccr-f9efde9b-s15aac` clean, in sync with origin | git |
| Deployed build | `a601534` "ADMIN LOGIN / CLIENT LOGIN", state completed | Hostinger API |
| Runtime | Node 22, Next.js 16 standalone via `build:webpack`, LiteSpeed `lsnode` (idle exit after 300 s) | Hostinger API + runtime logs |
| Backend | **Next.js route handlers + server actions. No Express** (not in `package.json`) | Source |
| Env vars | `APP_URL`, `CRON_SECRET`, `DATABASE_URL`, `HEALTH_TOKEN`, `SESSION_SECRET` (setup key removed) | Hostinger API (names only) |
| Database | Supabase `growth-os-staging` (ap-south-1), 8 migrations, 32 tables with RLS, app login `growthos_app` | Supabase connector |
| Super Admin | `admin@scapemedia.in`, own password already set (no longer must-change); untouched by this phase | DB (read-only) |
| Setup | Locked ("Setup complete") | Live |
| Health | `ok:true, db:up, migrations 8, scheduler current` | Live `/api/health` |

## 3. Test results: live vs local

| Suite / check | Live (staging) | Local (prod build, least-privilege login) |
|---|---|---|
| Auth & roles (28 steps) | **22 passed**, 6 skipped. 3 locked-setup steps (verified live in Phase 5). 3 DB-only steps, **verified live separately** (second owner blocked; portal-switched session rejected; expired session rejected) | 25 passed, 3 setup steps skipped (existing-owner mode); 26/26 in fresh mode |
| Core flows | **25/25** | 25/25 |
| Phase 2 | ⛔ **Blocked**: the runner needs direct Postgres | 16/16 |
| Dealership pilot | ⛔ **Blocked**: same reason | 13/13 |
| RLS SQL suites | **6/6 on the staging DB** | 6/6 |
| Unit | — | 54/54 |
| Typecheck / lint | — | 0 errors / 0 errors (2 old warnings) |
| Production build | Hostinger build completed | 48 s, bracket guard passes |
| Dependency audit | — | 0 vulnerabilities |
| Security probes | Client-replayed admin action rejected; CSRF rejected; error pages leak nothing; webhooks fail closed | — |
| Responsive / errors | 0 overflow and 0 console errors across 13 pages × 3 viewports | — |

## 4. Security findings by severity

- **Critical 0, High 0, Medium 0 open.**
- **Low:**
  - P6-1: Not-found pages return HTTP 200 (cosmetic).
  - In-memory rate limits (reset on idle restart).
  - Inline-style CSP.
  - No staff 2FA.
  - Global job logs.
  - AI prompt-injection risk limited to text.
- **Info:** Supabase Auth leaked-password warning, not applicable.

Full table: SECURITY_REAUDIT.md.

## 5. CRM module status

- **Working and verified live:** Dashboard, Leads, Clients, Pipeline, Tasks, Content calendar + approvals, Campaigns (CSV), Automation Studio, Reports, Team, Permissions, Client portal, Settings, Integrations, Audit logs.
- **Partial:**
  - Deals: value on the lead; no separate deal object.
  - Conversations: no unified inbox.
  - Forms: webhook only; no builder.
  - Analytics: GA4 is planned only.
  - Calendar: content only.
- **Credentials required:** WhatsApp, Email, Razorpay billing, AI, Voice, Ads API sync.
- **Not implemented:** Contacts/Companies as separate objects, Appointments, Landing pages, File management, Facebook Pages/Instagram organic, third-party CRM sync.

Details: CRM_MODULE_AUDIT.md.

## 6. Integration status

- All 7 implemented providers show **Credentials required**. **None** are Connected, which is truthful: no credentials exist.
- Built-in lead webhook: **verified live**. Provider webhooks: **fail closed live**.
- On/off switch: verified live.

Details: INTEGRATION_STATUS.md (Phase 6 section).

## 7. Performance

| Metric | Live result |
|---|---|
| Time to first byte | 0.29–0.66 s from the sandbox |
| Page load | 0.46–1.45 s |
| JavaScript per page | about 140 KB compressed |
| DB latency | 6–108 ms; slowest query averages 10 ms |
| Cold start | about +1 s on the first request after 5 idle minutes (measured 1.75 s vs 0.4–0.8 s warm) |

No bottleneck was found, so nothing was optimised. Scale recommendations are in PERFORMANCE_AUDIT.md.

## 8. Backup and recovery

| Item | Status |
|---|---|
| Source, deployments, migrations, DNS export | ✅ Verified |
| Schema restore | ✅ Verified locally (every test run) |
| **Database data backup** | ❌ None exists (free plan); owner action |
| Hostinger site/MySQL backups | Owner download before 13 Dec |

Details: BACKUP_AND_RECOVERY_VERIFICATION.md.

## 9. Test data hygiene

- **Test workspace:** "QA Agency (test k0wos)", 7 test logins and 2 test clients.
- **Before deletion:** checked to contain only `.test`/`.invalid` accounts.
- **After deletion:** staging holds **only** the ScapeMedia workspace and `admin@scapemedia.in`, unchanged.
- **Probe:** the probe login attempt created **0** rows (checked).
- **Screenshots:** in `docs/screenshots` (01–17, 39–49), from the live test workspace (test data only).

## 10. Git and deployment references

- **Commits this phase:** tests (auth suite existing-owner mode + isolation check) and docs. **No app code changed**, so **no redeploy was needed**.
- **Live build:** `a601534` = app code at HEAD.

## 11. Owner actions required

1. **Database backup:** run `supabase db dump` (schema + `--data-only`) from your computer and keep it off-site, **or** approve Supabase Pro.
2. **Hosting:** renew before 13 Dec or accept downtime; download hPanel backups.
3. **Production domain:** approve `growth.scapemedia.in`.
4. **Production database:** choose to promote staging or resume `marketing-os`. I'll execute after approval.
5. **Integrations:** add provider credentials one at a time when you want them live.
6. **Optional:** run the Phase 2 and pilot suites live from your machine.
