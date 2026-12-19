# System of record: `crm.scapemedia.in` vs Growth OS

Audit date: 30 Nov 2026. **Read-only.** No login was attempted, and no data in the existing CRM was read or changed.

## What the existing CRM is (verified from its public bundle and headers)

| Item | Finding |
|---|---|
| Location | Hostinger shared hosting, `public_html/crm` (subdomain of `scapemedia.in`) |
| Stack | React single-page app + PHP 8.3 API (`x-powered-by: PHP/8.3.37`, `platform: hostinger`); database probably MySQL (not visible) |
| State | `GET /api/auth/setup-status` → `{"needsSetup":false,"hasOwner":true}`: set up and has an owner account |
| API surface | `/api/auth/*`; `/api/agency/{dashboard,clients,users,audit-logs}`; `/api/agency/clients/:id/{workspace,onboarding}`; `/api/workspaces/:id/{dashboard,contacts,leads,leads/:id/stage,pipelines,tasks}` |
| Branding | "ScapeMedia CRM — Conversational Marketing OS"; WhatsApp is referenced in the UI |
| Unknown | Data volume, how many real records it holds, whether WhatsApp is actually connected, who uses it daily |

## Feature comparison

| Capability | Existing CRM | Growth OS |
|---|---|---|
| Clients / workspaces | ✅ (with onboarding) | ✅ (per-client pipelines, custom fields, webhook) |
| Contacts | ✅ separate entity | Leads only (a lead is the contact). No separate contacts table. |
| Leads + stages + pipelines | ✅ | ✅ (+ dealership pipeline, drag-and-drop board, scoring, duplicate merge) |
| Tasks | ✅ | ✅ (+ automation-created, overdue scheduler) |
| Users / roles / audit log | ✅ | ✅ (+ database-level tenant isolation, 5 test suites) |
| Conversations (WhatsApp) | Referenced | ✅ inbound/outbound with consent, 24h window, delivery status |
| Campaigns / ads data | Not seen | ✅ Meta/Google sync + CSV |
| Automation, AI, billing, client portal, reports | Not seen | ✅ |
| Lead capture webhooks / API | Not seen (internal API only) | ✅ per-client signed URL |

## Recommendation

1. **Authoritative CRM:** **Growth OS.** It has the lead-capture endpoints, duplicate protection, database-enforced tenant isolation, consent records and the test coverage the pilot needs.
2. **Marketing automation:** **Growth OS.** It's the only one with automations, WhatsApp policy, ads data and reporting.
3. **Lead data flow:** every source (Meta/Google forms, website, CarDekho/marketplaces via Zapier or email-to-webhook, WhatsApp) → the **Growth OS client webhook** → one lead per person per client. The existing CRM receives **no new leads** once the pilot starts.
4. **Preventing duplicates:**
   - Growth OS now merges repeat enquiries by phone (last 10 digits) or email within a client, logging a "repeat enquiry" instead of creating a new lead. This covers the webhook, manual entry and CSV import.
   - Run one-way migration only, never two-way sync, so there are never two places editing the same lead.
5. **Preserving existing functionality:** leave `crm.scapemedia.in` running and untouched in **read-only use** during the pilot (no new data entry), so history stays available. Retire it only after the migration below is reconciled and you approve.

## Migration plan (needs your approval; nothing has been done)

1. You confirm what real data the existing CRM holds, and give me a **read-only export**: hPanel → Databases → phpMyAdmin → Export as CSV/SQL, or its own export feature.
2. I map its tables to Growth OS: clients → clients; contacts + leads → leads; stages → pipeline stages; tasks → tasks.
3. **Dry run** into a local copy of Growth OS. The duplicate guard merges repeats. Then reconcile record counts per client and spot-check 10 records.
4. Import into production Growth OS with the CSV importer (no automations fire on import, so nobody gets messaged).
5. Freeze the existing CRM (read-only) and keep it 60 days; then archive it with a final export stored off-site.

**Lowest-risk alternative:** if the existing CRM holds little or no real data, skip the migration. Start the pilot clean in Growth OS and archive the old CRM later.
