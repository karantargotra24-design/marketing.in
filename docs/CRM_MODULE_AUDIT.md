# CRM module audit (Phase 6)

**Date:** 1 Dec 2026 · **Code:** `ad9c87f` (deployed) / branch `ccr-f9efde9b-s15aac` · **Staging:** https://engaged-slateblue-quetzal-61.hostingersite.com

**Status labels:**
- **Verified live:** exercised on the Hostinger staging site against Supabase.
- **Verified locally:** production build + least-privilege DB login, local Postgres.
- **Inferred:** from code reading only.
- **Not implemented:** the module doesn't exist in the code.

**Stack (from source):** Next.js 16 App Router, server actions and route handlers. **There is no Express server.** PostgreSQL (Supabase) with RLS; every signed-in query runs as role `authenticated`.

**Role abbreviations:** SA = Super Admin, AA = Agency Admin, TM = Agency Team Member, CA = Client Admin, CM = Client Team Member.

## Summary

| Module | Status | Live? |
|---|---|---|
| Dashboard | Working | **Verified live** (core suite) |
| Leads (= contacts) | Working | **Verified live** |
| Contacts (separate module) | **Not implemented**; leads hold the contact data | — |
| Companies | **Not implemented**; client workspaces are the companies | — |
| Clients | Working | **Verified live** |
| CRM pipeline | Working | **Verified live** |
| Deals | **Partial**: lead value + won/lost stages; no separate deal object | Verified live (value on board) |
| Tasks | Working | **Verified live** |
| Calendar | ✅ **Added 1 Dec** (`/calendar`): week/agenda of appointments, plus the content calendar | **Verified live** |
| Appointments | ✅ **Added 1 Dec**: test drive, site visit, meeting, call, consultation; booked from the lead page; IST times; status (completed/cancelled/no-show); client portal shows upcoming ones (internal notes hidden) | **Verified live** (11:15 IST stored as 05:45 UTC) |
| Conversations | ✅ **Unified inbox added 30 Nov** (`/conversations`): every WhatsApp/email thread, filters, needs-reply; replies via the lead's Engage panel | Local; deployed |
| WhatsApp | Implemented; **credentials required** | Webhook fail-closed live; signed-webhook flows locally |
| Email (Resend) | Implemented; **credentials required** | Same as WhatsApp |
| Campaigns | Working (CSV import + API sync code) | **Verified live** (Meta CSV import) |
| Marketing automation | Working (Automation Studio) | **Verified live** |
| Forms | ✅ **Form builder added 1 Dec** (`/forms`): up to 20 fields, custom fields, WhatsApp/call consent, source; plus the lead webhook and Meta Lead Ads | **Verified live** |
| Landing pages | ✅ **Hosted form pages added 1 Dec** (`/f/<token>`): headline, intro, mobile-first, embeddable on the client's site, lead + task created on submit | **Verified live** (mobile) |
| Reports | Working | **Verified live** |
| Analytics | ✅ KPIs + **GA4 website traffic in reports (added 30 Nov)**; needs a GA4 service-account key | Verified live (KPIs); GA4 unit-tested |
| Team management | Working | **Verified live** (auth suite) |
| User permissions | Working (5 roles, server + RLS) | **Verified live** |
| Client portal | Working | **Verified live** |
| File management | **Not implemented**: CSV uploads are parsed, not stored | — |
| Billing & subscriptions | Working locally; Razorpay **credentials required** | Page live; Razorpay flows locally (Phase 2 suite) |
| Settings | Working | **Verified live** |
| Integrations | Working (honest statuses, test, on/off) | **Verified live** |
| Audit logs | Working | **Verified live** (AA can read, TM cannot) |

## Details

### Dashboard
1. **Function:** KPIs (leads, conversions, pipeline value, tasks due, ad spend), recent activity.
2. **Tables:** `leads`, `tasks`, `pipeline_stages`, `ad_insights`, `campaign_metrics`.
3. **Endpoints:** page `/dashboard`.
4. **Roles:** staff (SA/AA/TM); clients are redirected to `/portal`.
5. **UI:** `src/app/(app)/dashboard`.
6. **Errors:** empty states when no data.
7. **Tests:** core suite "dashboard and report render with data" (live).
8. **Gaps:** none blocking.
9. **Security:** RLS-scoped queries.

### Leads (contacts)
1. **Function:**
   - Capture by manual form, CSV import (2 MB limit, invalid rows reported) and per-client webhook.
   - Duplicate merge by phone or email.
   - Scoring with reasons, assignment, stage moves, timeline (notes, calls, WhatsApp, email), consent flags (WhatsApp/call/email opt-out).
   - CSV export with formula-injection protection.
2. **Tables:** `leads`, `activities`, `pipeline_stages`, `messages`, `calls`.
3. **Endpoints:** `/leads`, `/leads/[id]`, `leads/actions.ts`, `POST /api/webhooks/leads/[token]`, `GET /api/leads/export`.
4. **Roles:**
   - SA/AA/TM: full.
   - CA/CM: no lead pages; the client sees aggregated data only in the portal report.
5. **UI:** table plus board, responsive.
6. **Validation:** zod schemas; webhook returns 422 on bad input and 404 on a bad token.
7. **Tests:** live core: 8 lead steps; unit scoring/schema tests; pilot suite (duplicates, consent, assignment) locally.
8. **Gaps:** no separate contact or company entity (a lead *is* the contact).
9. **Security:** export 401 without session, 403 for clients and before a forced password change; webhook token is 256-bit and rotatable.

### Clients (companies)
1. **Function:** workspace per client: business details, custom lead fields, pipeline template (dealership etc.), webhook URL + rotation, ad account mapping, portal logins (CA/CM), portal subscription gating.
2. **Tables:** `clients`, `client_users`, `pipeline_stages`.
3. **Endpoints:** `/clients`, `/clients/[id]`, `clients/actions.ts`.
4. **Roles:** staff edit; only SA/AA delete, add client logins or rotate the webhook.
5. **UI:** list + detail tabs.
6. **Validation:** zod.
7. **Tests:** live core + auth suites.
8. **Gaps:** —.
9. **Security:** the webhook token column isn't selectable by `authenticated` (column grant); cross-agency inserts are blocked by triggers + RLS (`rls_growth_os`).

### Pipeline / Deals
- **Function:** stages per client (kinds `open`/`won`/`lost`), drag between stages, deal **value** on the lead, won/lost reporting.
- **Gap:** no deal object separate from the lead, and no multiple deals per contact.
- **Tests:** pilot steps 10–11 (local), board render (live).

### Tasks
- **Function:** create, assign, due dates, priority, complete; auto-created by automations, webhooks ("call in 15 min") and AI call hand-off.
- **Table:** `tasks`. **Page:** `/tasks`.
- **Roles:** staff.
- **Tests:** live core ("webhook lead … gets a task").

### Calendar / Appointments
- **Content calendar:** `content_posts` with statuses draft → in_review → approved/changes_requested → published, and client approvals (CA only).
- **Appointments (1 Dec):** `agency.appointments` (migration 10). Booked from the lead page or `/calendar`; times entered and shown in IST; assignee can be an owner, admin or member; staff-only edits, admin-only delete; portal read-only for the client's own appointments, notes hidden.

### Conversations / WhatsApp / Email
- **AI conversations:** private per user (RLS `ai_conv_own`).
- **WhatsApp Cloud API:**
  - Sends templates and session text.
  - Enforces opt-in, STOP and the 24-hour window.
  - Inbound webhook attaches messages to the lead.
- **Resend email:** one-click unsubscribe; bounce/complaint suppression.
- **Without credentials:** sends are logged as **skipped** with the reason (verified live: "WhatsApp skipped, logged").
- **Tables:** `messages`, `ai_conversations`, `ai_messages`.
- **Unified inbox:** `/conversations` (30 Nov).

### Campaigns / Marketing / Analytics
- **Function:**
  - Meta and Google Ads CSV import (live-verified) and API sync code (needs tokens).
  - Campaign metrics, ad-level insights, AI recommendations.
  - Client report with conversions and spend.
- **Tables:** `campaigns`, `campaign_metrics`, `ad_insights`, `sync_runs`.
- **Gap:** GA4 / website analytics is only "Planned".

### Marketing automation
- **Function:** Automation Studio with triggers (lead created, stage changed, schedule) and actions (assign, task, WhatsApp, email, webhook, AI qualify), dry run, run log, templates.
- **Scheduler:** Hostinger cron every 15 minutes.
- **Tables:** `automations`, `automation_runs`, `job_runs`.
- **Tests:** live core (templates, stage automation).

### Forms / Landing pages
- **Form builder (1 Dec):** `agency.lead_forms` (migration 10); fields map to lead fields or the client's custom fields; turn a form off at any time.
- **Hosted pages:** `/f/<token>`; honeypot, minimum fill time, per-IP rate limit, server-side validation; input kept after a validation error; embeddable (only `/f/` may be framed).
- **Still external:** a fully designed landing-page builder (sections, images). The hosted form page covers lead capture.

### Reports
- **Function:** per-client report (`/reports/[clientId]`) and portal report: leads, conversions, spend, CPL.
- **Tests:** live core; pilot step 12 (local).

### Team management / User permissions
- **Function:**
  - Settings → Team: add login (AA can't add admins), role change (SA only), reset password (temporary password + forced change), enable/disable.
  - Five roles enforced in server code and RLS (AUTHENTICATION.md).
- **Tests:** live auth suite (22 passed) + `rls_roles` on staging.

### Client portal
- **Function:**
  - Own client's KPIs, report and content approvals (CA only); billing (CA only).
  - Subscription gating when enabled.
  - Separate CLIENT LOGIN; a client session never renders staff pages.
- **Tests:** live auth + core.

### File management
- Not implemented. Uploaded CSVs are parsed in memory (2–3 MB limits) and not stored, so there's no file-storage attack surface.

### Billing & subscriptions
- **Function:**
  - Plans (SA only), subscriptions and payment-link invoices through Razorpay.
  - Idempotent signed webhook.
  - Manual mark-paid fallback.
  - Invoices saved locally when Razorpay is off or not configured.
- **Tables:** `billing_plans`, `client_subscriptions`, `invoices`, `billing_events`.
- **Status:** **credentials required** for live Razorpay.

### Settings / Integrations / Audit logs
- **Settings:** agency branding (SA/AA), my account (password, sessions, sign-out everywhere), System monitoring (SA).
- **Integrations:** see INTEGRATION_STATUS.md.
- **Audit logs:** append-only `audit_logs`. SA/AA read; nobody can edit or delete them through the app. Verified live that TM and clients can't see them.
