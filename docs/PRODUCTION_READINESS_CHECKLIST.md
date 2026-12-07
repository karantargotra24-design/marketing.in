# Production readiness checklist (Phase 6)

**Date:** 30 Nov 2026 · **Environment assessed:** staging (Hostinger `engaged-slateblue-quetzal-61.hostingersite.com` + Supabase `growth-os-staging`)

**Decision: CONDITIONALLY READY.**
- **Done:** the application meets every functional and security criterion on staging.
- **Conditions before real clients go on it:**
  - a database backup routine;
  - the hosting renewal decision;
  - production setup on an approved domain.

## Acceptance criteria (from the Phase 6 brief)

| Criterion | Status | Evidence |
|---|---|---|
| Authentication works across all five roles | ✅ **Verified live** | Auth suite in an isolated test workspace: Super Admin (test owner), Agency Admin, Team Member, Client Admin, Client Team Member |
| Portal separation enforced server-side | ✅ **Verified live** | Wrong-portal sign-in rejected with no session; a session moved to the other portal in the DB is rejected |
| No unauthorized access in tested scenarios | ✅ **Verified live** | Client replay of an agency server action rejected (0 rows); CSRF from a foreign origin rejected; deep links, export API, cron, staff pages |
| Critical RLS checks pass | ✅ **Verified on staging DB** | 6/6 SQL suites (catalog, isolation, growth_os, phase2, hardening, roles) |
| Core workflows pass live acceptance | ✅ **Verified live** | Core suite **25/25** on Hostinger + Supabase |
| Phase 2 and dealership pilot verified or documented as blocked | ⛔ **Blocked live** (documented) · ✅ verified locally | Their runner needs direct Postgres; the sandbox proxy carries HTTPS only, and you declined a Supabase account token. Local: 16/16 and 13/13 with the same least-privilege DB login |
| Critical security findings resolved | ✅ | Critical 0 · High 0 · Medium 0 open (SECURITY_REAUDIT.md) |
| Database backups verified | ❌ **Not met** | The free Supabase plan has no backups; no `db dump` exists yet (BACKUP_AND_RECOVERY_VERIFICATION.md) |
| Production build succeeds | ✅ Verified | Local 48 s; Hostinger builds completed |
| Deployment health green | ✅ **Verified live** | `/api/health`: ok, db up, 8 migrations, scheduler current |
| No critical runtime errors | ✅ **Verified live** | 0 page/console errors across 13 pages × 3 viewports; runtime log has only the known harmless redirect warning + idle exits |
| Existing websites and unrelated systems untouched | ✅ Verified | No DNS change (zone exported read-only), `crm.scapemedia.in` untouched, your Super Admin untouched, setup still locked |

## Conditions to reach PRODUCTION READY

| # | Condition | Who | Type |
|---|---|---|---|
| 1 | Create a database backup routine: run `supabase db dump` regularly from your computer, **or** move Supabase to Pro (daily backups) | You | Action / purchase decision |
| 2 | Decide hosting renewal before **13 Dec** (plan is non-renewing; sites go offline at expiry) and download hPanel backups | You | Purchase decision |
| 3 | Approve the production domain (`growth.scapemedia.in` recommended; `crm.scapemedia.in` is the live existing CRM) | You | Approval |
| 4 | Production database: either promote `growth-os-staging` or resume `marketing-os` + migrate (8 migrations) + `growthos_app` login | You approve, I execute | Approval |
| 5 | Provider credentials, one at a time, each with a read-only live test: Razorpay test keys, Resend + domain DNS, WhatsApp (Meta verification), Meta/Google Ads tokens, Anthropic key, ElevenLabs (after legal review) | You | Credentials |
| 6 | Optional: run Phase 2 + pilot suites live from a machine with Postgres access (commands in PHASE5 report §13) | You | Optional |
| 7 | Optional, before scale: performance items in PERFORMANCE_AUDIT.md (RLS `(select auth.uid())`, FK indexes) | Me, after measurement with real data | Later |
