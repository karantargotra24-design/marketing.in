# Master project status: ScapeMedia Growth OS

**Updated:** 1 Dec 2026 (evening) · **Staging:** https://engaged-slateblue-quetzal-61.hostingersite.com · **Deployed:** `c65feb7` · **Production:** https://os.scapemedia.in (**live since 1 Dec 2026**, deployed `3f987a9`; awaiting first Super Admin setup)

**Overall status: staging feature-complete, including calendar/appointments and lead forms (added 1 Dec). Waiting on Anthropic credits, provider credentials and your production decisions.**

## 1. Integrations (live checklist)

| # | Integration | Code | Live status (staging) | Evidence | What's needed next |
|---|---|---|---|---|---|
| 1 | Anthropic Claude | ✅ (official SDK test) | ❌ **Connection failed: no credits** | Key valid, `claude-opus-5-5` available, but the free token-count call returns "credit balance is too low" (1 Dec). AI replies can't run | **You:** add credits, console.anthropic.com → Billing (purchase 🔒) |
| 2 | Razorpay | ✅ (+ live-key guard, no test-mode notifications) | ⏳ Credentials required | Read-only test + webhook signature tested (unit) | **You:** test keys + webhook secret (INTEGRATION_SETUP_GUIDE §2) |
| 3 | Resend email | ✅ | ⏳ Credentials required | Domain-verification aware test | Domain DNS (**your approval**) + sending key |
| 4a | Meta Ads reporting | ✅ | ⏳ Credentials required | Ad-account access test | System-user token (`ads_read`) |
| 4b | Meta Lead Ads (new) | ✅ | ⏳ Credentials required | Full signed-webhook flow verified locally (mock Graph); live endpoint fails closed | Token with `leads_retrieval`, app secret, verify token, Page IDs |
| 5 | Google Ads | ✅ | ⏳ Credentials required | Developer-token-aware test | MCC developer token (**Basic access approval by Google**), OAuth client, refresh token |
| 6 | WhatsApp Cloud API | ✅ | ⏳ Credentials required | Number + webhook checks | Meta business verification, number, token, templates |
| 7 | ElevenLabs voice | ✅ | ⏳ Credentials required | Phone-number test, no calls placed | Key, number, post-call secret, **legal review** |
| 8 | Outbound webhooks | ✅ (signing mandatory) | ✅ **Connected and verified** | Signed self-test + 6 live signature tests | — |
| 9 | Google Analytics 4 (new) | ✅ | ⏳ Credentials required | JWT accepted by Google's live token endpoint; 11 unit tests | Service-account key; Viewer on each GA4 property |
| — | Inbound lead webhook | ✅ | ✅ Built in · working | Live (Phase 6) | — |
| — | CSV import/export | ✅ | ✅ Built in · working | Live (Phase 6) | — |

**Connected with a live provider test:** outbound webhook signing. Anthropic's key is valid but the account has no credits, so it shows Connection failed. Nothing else is shown as Connected.

## 2. Modules

| Module | Status | Verified |
|---|---|---|
| Dashboard, Clients, Leads, Pipeline, Tasks | ✅ Working | Live (core suite 25/25) |
| **Conversations (new unified inbox)** | ✅ Working | Local (filters, needs-reply, opens the reply panel, mobile); deployed |
| Deals | ⚠️ Partial: value and won/lost on leads; no separate deal object | Live |
| Campaigns (CSV + API sync) | ✅ Working (API sync needs credentials) | Live (CSV) |
| Automations | ✅ Working | Live |
| Reports + **website traffic (GA4, new)** | ✅ Working (traffic needs a GA4 key) | Live (reports) |
| Content calendar + approvals | ✅ Working | Live |
| AI Center | ⚠️ Built; **blocked by Anthropic credits** | Key + model verified; Messages API refuses until credits are added |
| **Calendar + appointments (new, 1 Dec)** | ✅ Working | Live: IST booking, lead page card, portal "Upcoming" (notes hidden) |
| **Subscription & entitlement engine (new, 1 Dec)** | ✅ Working | Plans, per-client modules/limits, overrides, trials, grace, suspension, MRR. Enforced server-side. Live verified (docs/SUBSCRIPTION_ENGINE_REPORT.md) |
| **Lead form builder + hosted form pages (new, 1 Dec)** | ✅ Working | Live: create form, mobile submit → lead, bot-speed block, input kept on error |
| Team, permissions (5 roles), client portal, audit logs | ✅ Working | Live |
| Integration Center | ✅ Working | Live |
| **Backup / restore (new)** | ✅ Working | Local and live (BACKUP_AND_RECOVERY.md) |
| Billing | ✅ Code ready; Razorpay credentials required | Local |
| Not built | File storage (needs a storage decision), separate Contacts/Companies (leads and clients cover these), a separate Deal object (value + won/lost live on leads), a designed landing-page builder | — |

## 3. Platform

| Area | Status |
|---|---|
| Authentication | ✅ ADMIN/CLIENT portals, sessions, forced password change, rate limits (live) |
| Security | ✅ Critical/High/Medium open: 0 (SECURITY_AUDIT.md, SECURITY_REAUDIT.md) |
| RLS | ✅ 36/36 tables, 6/6 SQL suites (local); catalog guard passes on staging after migration 11 |
| Scheduler | ✅ Every 15 minutes; changed credentials verified on the next tick; daily full re-check; no duplicate runs |
| Backups | ✅ In-app backup + verified restore (now covers every table, fixed 1 Dec). ⚠️ No automatic database backups on the free plan |
| Hosting | ⚠️ **Hostinger plan non-renewing; expires 13 Dec 2026** |

## 4. Waiting on you (approval or credentials)

| # | Item | Type |
|---|---|---|
| 1 | **Anthropic credits** (AI Center won't reply without them) | Purchase 🔒 |
| 1b | Razorpay **test** keys + webhook secret: the variable was entered with the key itself as its *name*. Delete it, regenerate the test key, add `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Credentials (next provider) |
| 2 | Renew Hostinger hosting before 13 Dec | Purchase 🔒 |
| 3 | ~~Production database~~: `growth-os-production` (Supabase free, Mumbai) created 1 Dec. Upgrade to Pro (~₹2,100/mo, daily backups) before paying clients | Purchase 🔒 (later) |
| 4 | ~~Create `os.scapemedia.in` website + DNS record~~ | ✅ Done 1 Dec (approved) |
| 5 | Resend domain DNS records | Approval 🔒 |
| 6 | Meta app / system user, Google Cloud project, Google Ads developer token | Your dashboards (no signed-in browser here) |
| 7 | After credits: one paid AI generation test (a few paise) to verify the AI Center end to end | Approval |
