# Production launch checklist: gated

Status today (30 Nov, Phase 4): **DATABASE NOT CONNECTED on staging** (`DATABASE_URL` missing in hPanel). Earlier status: **READY FOR STAGING.** Gates 1 and 5 are complete. Gate 2 is mostly complete, pending your hPanel access. Everything from Gate 3 onwards needs your approval or credentials.

## Gate 1: Audit ✅

- [x] Branch verified: `ccr-f9efde9b-s15aac` = remote.
- [x] All suites re-run independently.
- [x] RLS: 32/32 tables audited one by one; 4 findings fixed and proven by tests.
- [x] Existing CRM audited read-only; recommendation in CRM_SYSTEM_OF_RECORD.md.

## Gate 2: Hosting (mostly ✅, needs you for the rest)

- [x] Plan identified: `hostinger_unlimited_v6`. "Unlimited" is the renamed Business plan, which includes Node.js.
- [ ] **You:** re-authorise the Hostinger connector, or confirm in hPanel that "Add website → Node.js app" is offered on this order and note its limits.
- [x] **Approved (30 Nov):** a staging Node.js app (`staging-os.scapemedia.in`) to prove outbound DB connectivity (finding M1) and the 120 s limit (M2).
- [x] Staging database: new free Supabase project `growth-os-staging` (Mumbai, $0). It is separate from production `marketing-os`, which stays untouched and paused.
  - 4 migrations applied, plus the locked-down tracking table.
  - **5/5 RLS suites pass on real Supabase.**
  - Security advisor: only the intentional deny-all tables are flagged (INFO).
  - Staging owner login seeded; the password is kept in a private file, not in Git.
- [x] **Staging app live (30 Nov):** `https://engaged-slateblue-quetzal-61.hostingersite.com`.
  - Free temporary domain, so no DNS change.
  - Archive upload, Node 22, `build:webpack`. Build and publish completed in about 1 minute.
  - HTTPS, HSTS, CSP and frame headers verified live.
  - Env vars set: APP_URL, SESSION_SECRET, CRON_SECRET, HEALTH_TOKEN.
- [ ] **You:** add `DATABASE_URL` in hPanel for this site (Supabase growth-os-staging → Connect → **Transaction pooler**, port 6543; IPv4-compatible). Then health must show `db: up` (closes M1).

## Gate 2b: Phase 4 (done unless noted)

- [x] Five roles, one-time Super Admin setup, forced password change, admin reset, sign out everywhere, password reset (email-gated) (AUTHENTICATION.md).
- [x] Integration Center: honest statuses and on/off switch (INTEGRATION_STATUS.md).
- [x] Staging DB: migration 5 applied; RLS catalog + roles suites pass on real Supabase; placeholder owner removed so `/setup` is open.
- [x] Staging app redeployed (`build:webpack` stored as the default build script); `SETUP_TOKEN` set.
- [ ] **You:** add `DATABASE_URL` (Supabase growth-os-staging → Connect → Transaction pooler) in hPanel. Then I verify `db: up` and run all 4 browser suites live.
- [ ] **You:** create your Super Admin at `/setup` with the setup key (private file), then remove `SETUP_TOKEN`.
- [ ] **You decide:** hosting renewal (expires 13 Dec; sites are offline until renewal; 30-day reactivation window).
- [ ] **You approve:** permanent domain `growth.scapemedia.in` (`crm.scapemedia.in` is the live existing CRM).

## Gate 3: Infrastructure (needs approval)

- [ ] Resume Supabase `marketing-os` (free tier pauses after inactivity; Pro plan avoids pausing and adds backups).
- [ ] Backup → `db:migrate` (5 migrations) → `test:rls` (6 suites) → first owner via `/setup` with a one-time `SETUP_TOKEN`.
- [ ] Create `growth.scapemedia.in` Node.js app (once approved); SSL + Force HTTPS; build script `build:webpack`.
- [ ] Set the required env vars (DEPLOYMENT.md §3).
- [ ] Hostinger cron every 15 minutes → `/api/cron`.

## Gate 4: Integrations (needs credentials; one at a time)

- [ ] Anthropic key → test.
- [ ] Razorpay **test** keys → ₹1 test payment.
- [ ] WhatsApp (Meta verification + templates) → message to your own number.
- [ ] Resend (domain DNS approval) → send to yourself.
- [ ] Meta Ads token → sync the pilot account.
- [ ] Google Ads (only if used).
- [ ] ElevenLabs **only after legal review**.

## Gate 5: Security ✅

- [x] 0 critical, 0 high open. Medium M1/M2 close on staging.

## Gate 6: Staging verification

- [ ] Run `test:e2e`, `test:e2e:phase2` and `test:e2e:pilot` against staging (test data only).

## Gate 7: Production approval (your decision)

Approve, explicitly and individually:
- [ ] Hostinger app creation.
- [ ] Supabase resume and migrations.
- [ ] DNS/subdomain.
- [ ] Deploy.
- [ ] Each provider going live.
- [ ] Real WhatsApp/email sends.
- [ ] AI calls.
- [ ] Any change to the existing CRM.

## Gate 8: Launch

- [ ] Deploy → health → sign-in → System page green.
- [ ] Real dealership onboarded: client workspace, salesperson login, dealer-principal portal login, routing automation, lead form webhook with consent checkbox.
- [ ] First 48 hours: check the System page twice a day; review the automation run log.
- [ ] Daily backup running.
