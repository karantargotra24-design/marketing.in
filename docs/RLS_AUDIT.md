# Row Level Security audit: schema `agency`

Audit date: 30 Nov 2026 · Database: PostgreSQL 16 locally (production target: Supabase PostgreSQL 17) · Migrations 1–4 applied.

## How the count was verified

The count comes from the live catalog, not from the docs:

```sql
select count(*), count(*) filter (where relrowsecurity)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'agency' and c.relkind = 'r';
-- 32 | 32
```

- **43 tables, 43 with RLS enabled** (`meta_lead_events` added in `20261205000001`; appointments/lead_forms/client_entitlements in later migrations; the 7 WhatsApp tables below in `20261208000001`). Checked by `supabase/tests/rls_catalog.sql`.
- The Phase 2 report draft said "31"; that was a counting error in the prose, corrected before commit `a20ce34`.
- `supabase/tests/rls_catalog.sql` now **fails automatically** if the table count changes without this audit being updated, or if any table:
  - lacks RLS,
  - is granted to `anon` or `PUBLIC`,
  - has a policy for a role other than `authenticated`,
  - has no policy without being on the deny-all list.

**Roles:**
- **staff** means `owner` or `member` of the same agency.
- **client** is a client-portal login, limited to the clients in `client_users`.
- **Every policy targets the `authenticated` role only.** `anon` and `PUBLIC` have no grants on any table.
- **The server reaches the database two ways:**
  - As the signed-in user (`asUser`: `set local role authenticated` plus JWT claims), so RLS applies.
  - Through a privileged connection (`asSystem`) used only for login, sessions, signed webhooks, the scheduler, automations, team creation and monitoring. Each of these call sites scopes its queries explicitly by agency/client id (42 call sites in 15 files, reviewed in SECURITY_AUDIT.md).

## Table-by-table results

| # | Table | RLS | Read | Write | Tenant isolation | Findings → status |
|---|---|---|---|---|---|---|
| 1 | activities | ✅ | staff (own agency) | staff | agency_id + tenant-ref trigger | **F1** client could read internal notes/AI notes → **fixed** (staff-only read) |
| 2 | ad_insights | ✅ | staff; client (own client) | staff | agency_id, client_id, campaign guard | none |
| 3 | agencies | ✅ | own agency | owner (update) | id = current agency | none |
| 4 | ai_agents | ✅ | staff | owner only (insert/update/delete) | agency_id | **F2** members could insert/delete agents → **fixed** |
| 5 | ai_conversations | ✅ | creator only | creator only | user_id + agency, agent guard | none |
| 6 | ai_messages | ✅ | creator's conversations | creator's conversations | via conversation | none |
| 7 | audit_logs | ✅ | owner | staff insert own rows; no update/delete grants | agency_id, actor = self | none (append-only) |
| 8 | automation_runs | ✅ | staff | staff insert; owner update/delete | agency_id, automation guard | **F4** members could rewrite/delete logs → **fixed** |
| 9 | automations | ✅ | staff | staff | agency_id, client guard | none |
| 10 | billing_events | ✅ | owner | none (server only) | agency_id | none |
| 11 | billing_plans | ✅ | staff | owner (insert/update/delete) | agency_id | **F3** members could edit/delete plans → **fixed** |
| 12 | calls | ✅ | staff | staff | agency/client/lead/voice-agent guards | **F1** client could read call summaries → **fixed** |
| 13 | campaign_metrics | ✅ | staff; client (own) | staff | client + campaign guard | none |
| 14 | campaigns | ✅ | staff; client (own) | staff | client guard | none |
| 15 | client_subscriptions | ✅ | staff; client (own) | staff | client guard + plan-agency trigger | none |
| 16 | client_users | ✅ | self or staff | owner | agency_id | none |
| 17 | clients | ✅ | staff; client (own); **webhook token column not readable** | staff (delete: owner) | agency_id, agency lock trigger | none |
| 18 | content_posts | ✅ | staff; client (own) | staff; client only via `client_review_post()` | client guard | none |
| 19 | credentials | ✅ | **nobody** (no policy, no grant) | server only | n/a | by design (password hashes) |
| 20 | error_events | ✅ | owner (own agency + system rows) | server only | agency_id | Low: system rows (agency_id null) are visible to any owner. Acceptable while the deployment has one agency. |
| 21 | integrations | ✅ | owner | owner | agency_id | none |
| 22 | invoices | ✅ | staff; client (own) | staff | client guard | none |
| 23 | job_runs | ✅ | owner | server only | global (no agency column) | Low: global job names/counts are visible to any owner. Contains no tenant data. Acceptable while the deployment has one agency. |
| 24 | leads | ✅ | staff; client (own client) | staff | client/stage/owner guards | none |
| 25 | messages | ✅ | staff | staff; owner-only delete | client/lead guards | **F4** members could delete delivery logs → **fixed** |
| 26 | notifications | ✅ | recipient only | staff insert (recipient must be in agency); recipient update | user-agency trigger | none |
| 27 | pipeline_stages | ✅ | staff; client (own) | staff | client guard | none |
| 28 | profiles | ✅ | self; staff see agency | owner | agency lock trigger | none |
| 29 | sessions | ✅ | **nobody** | server only | n/a | by design (token hashes) |
| 30 | sync_runs | ✅ | staff | staff (server writes) | client guard | none |
| 31 | tasks | ✅ | staff | staff | client/lead/assignee guards | none |
| 32 | voice_agents | ✅ | staff | staff | client guard | **F1** client could read call scripts → **fixed** |
| 33 | meta_lead_events | ✅ | staff (own agency) | server only (webhook) | agency/client FKs | added 5 Dec (Meta Lead Ads idempotency; no lead content stored) |
| 34 | whatsapp_settings | ✅ | staff (own agency) | owner only | agency_id, agency lock | added 8 Dec: test/production mode, test recipients |
| 35 | conversation_state | ✅ | staff | staff | agency_id + client/lead guard | added 8 Dec: unread, assignment, open/closed |
| 36 | conversation_notes | ✅ | staff | staff | agency_id + client/lead guard | added 8 Dec: internal notes, never sent |
| 37 | message_status_events | ✅ | staff | staff (server writes) | agency_id, message FK | added 8 Dec: delivery status history |
| 38 | webhook_events | ✅ | owner | server only | agency_id (nullable) | added 8 Dec: idempotency + health, counts only, no message text |
| 39 | whatsapp_templates | ✅ | staff | owner only (server sync) | agency_id | added 8 Dec |
| 40 | ai_reply_suggestions | ✅ | staff | staff | agency_id + client/lead guard | added 8 Dec: AI drafts, sent only after a person approves |

**Remediation:** migration `20261201000001_rls_hardening.sql` (policies only, no data changes).

**Proven by:** `supabase/tests/rls_hardening.sql`.

## Automated tenant-isolation tests (latest run: all passed)

| Test file | Proves |
|---|---|
| `rls_isolation.sql` | Agencies A and B can't see each other's clients; a client login sees only its own client |
| `rls_growth_os.sql` | Cross-agency reads and writes blocked; cross-tenant references refused by triggers; clients read-only; private AI chats; credentials and webhook tokens unreadable; content approval only through the vetted function |
| `rls_phase2.sql` | Messages, ad insights, invoices, subscriptions, job/error logs, owner-only AI usage, cross-agency plan guard |
| `rls_hardening.sql` | F1–F4 above |
| `rls_catalog.sql` | Every table has RLS; no anon/PUBLIC grants; authenticated-only policies; deny-all only for credentials and sessions |

**Application-level isolation** is also tested end to end:
- `tests/e2e/pilot.e2e.cjs`: a rival dealership's portal can't see the pilot's report, leads or export.
- `tests/e2e/growth-os.e2e.cjs`: client and member restrictions.

## Phase 4 changes (migration `20261202000001_roles_auth.sql`, 30 Nov 2026)

There are still **32 tables, 32/32 with RLS**: no table was added. The changes are policy-only:

| Policy / function | Before | After |
|---|---|---|
| `agency.is_staff()` | owner, member | owner, **admin**, member |
| `agency.is_admin()` (new) | — | owner or admin |
| `agency.my_admin_client_ids()` (new) | — | clients where the login is a **Client Admin** |
| `agencies_update`, `clients_delete`, `audit_select` | owner | owner or Agency Admin |
| `client_users` write | owner | owner or Agency Admin |
| `invoices_select`, `client_subscriptions_select` (client side) | any client login | **Client Admin only** (Client Team Members see no billing) |
| `client_review_post()` (content approval) | any client login | **Client Admin only** |
| `profiles` | 3 roles | 4 roles + `must_change_password`; **unique index: one owner per agency** |
| Owner-only (unchanged) | billing plans, billing events, integrations, AI agents, job runs, error events, AI usage | still **Super Admin only** |

**Tests:**
- New suite `supabase/tests/rls_roles.sql` covers: single owner, Agency Admin rights and limits, Team Member limits, Client Team Member with no invoices and no approvals, Client Admin with invoices and approvals.
- Locally: **6/6 suites pass**.
- On the **real staging Supabase** (`growth-os-staging`): catalog (32/32) and the roles suite both pass; the earlier 4 suites also passed there on 30 Nov.

## Production notes

- **Never expose schema `agency` through Supabase's Data API** (Settings → API → Exposed schemas). The app uses direct SQL; exposing the schema would add an attack surface that isn't needed.
- On Supabase, `postgres`/`service_role` bypass RLS. Use them only as the app's server connection, and only from the host's environment variables.
