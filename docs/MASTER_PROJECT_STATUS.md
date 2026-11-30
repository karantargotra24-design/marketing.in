# Master project status: ScapeMedia Growth OS

**Updated:** 30 Nov 2026 · **Staging:** https://engaged-slateblue-quetzal-61.hostingersite.com · **Deployed:** `8e39250` · **Production target:** https://os.scapemedia.in (not deployed; approval needed)

**Overall status: staging feature-complete for the approved scope. Waiting on provider credentials and your production decisions.**

## 1. Integrations (live checklist)

| # | Integration | Code | Live status (staging) | Evidence | What's needed next |
|---|---|---|---|---|---|
| 1 | Anthropic Claude | ✅ | ✅ **Connected and verified** | `claude-opus-5-5` available (Models API, 30 Nov 16:00 UTC); auto re-verified | — |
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

**Connected with a live provider test:** Anthropic and outbound webhook signing. Nothing else is shown as Connected.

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
| AI Center | ✅ Working with a live key | Key verified; a paid generation test needs your OK |
| Team, permissions (5 roles), client portal, audit logs | ✅ Working | Live |
| Integration Center | ✅ Working | Live |
| **Backup / restore (new)** | ✅ Working | Local and live (BACKUP_AND_RECOVERY.md) |
| Billing | ✅ Code ready; Razorpay credentials required | Local |
| Not built (outside the approved scope so far) | Appointments/meetings calendar, form builder, landing pages, file storage, separate Contacts/Companies | — |

## 3. Platform

| Area | Status |
|---|---|
| Authentication | ✅ ADMIN/CLIENT portals, sessions, forced password change, rate limits (live) |
| Security | ✅ Critical/High/Medium open: 0 (SECURITY_AUDIT.md, SECURITY_REAUDIT.md) |
| RLS | ✅ 33/33 tables, 6/6 SQL suites (local; staging catalog re-run after migration 9) |
| Scheduler | ✅ Every 15 minutes; changed credentials verified on the next tick; daily full re-check; no duplicate runs |
| Backups | ✅ In-app backup + verified restore. ⚠️ No automatic database backups on the free plan |
| Hosting | ⚠️ **Hostinger plan non-renewing; expires 13 Dec 2026** |

## 4. Waiting on you (approval or credentials)

| # | Item | Type |
|---|---|---|
| 1 | Razorpay **test** keys + webhook secret | Credentials (next provider) |
| 2 | Renew Hostinger hosting before 13 Dec | Purchase 🔒 |
| 3 | Production database choice (Supabase Pro recommended) | Decision / purchase 🔒 |
| 4 | Create `os.scapemedia.in` website + DNS record | Approval 🔒 |
| 5 | Resend domain DNS records | Approval 🔒 |
| 6 | Meta app / system user, Google Cloud project, Google Ads developer token | Your dashboards (no signed-in browser here) |
| 7 | One paid AI generation test (a few paise) to verify the AI Center end to end | Approval |
