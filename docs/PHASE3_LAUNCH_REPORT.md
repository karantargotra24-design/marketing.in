# Phase 3: launch readiness report

Date: 30 Nov 2026 · Branch `ccr-f9efde9b-s15aac` · **Deployment status: READY FOR STAGING** (not deployed)

## A. Executive status

**Already working, now independently reproduced on a fresh database and build:**
- 54/54 unit tests.
- All tenant-isolation suites.
- 25/25 original and 16/16 Phase 2 browser flows.
- 0 known dependency vulnerabilities.
- Backup and restore.

**Fixed in this phase:**
1. **RLS:** 4 policy findings (internal notes, call summaries and scripts were readable by client logins; members could create or delete AI agents; members could edit plans or delete logs). Fixed with migration `20261201000001_rls_hardening.sql`.
2. **Duplicate leads:** repeat enquiries created new leads. They now merge by phone or email within the client, across the webhook, manual entry and CSV import.
3. **Hostinger fit:**
   - The build now uses the standalone server (Hostinger's Next.js mode).
   - The scheduler is time-budgeted for the 120 s request limit.
4. **Consent at source:** lead forms can now pass WhatsApp/call consent, which is stored with its origin.
5. **Monitoring:** the System page now shows the last verified backup and payment-webhook activity (from real records).
6. **UX:** the leads table was unusable on phone and tablet (9 columns); it's now responsive. Fixed the report grammar ("1 new leads").
7. **Docs:** removed non-Hostinger hosting advice and corrected my earlier wrong guess that your plan couldn't run Node.js.

**Newly verified:**
- 32/32 tables audited one by one.
- A 13-step dealership pilot, including rival-dealership isolation.
- Security checks against the production build.
- The existing CRM's stack and API (read-only).

**Still blocked:**
- Every live provider test (no credentials).
- Hostinger account details (the connector needs re-authorisation).
- Outbound database connectivity from Hostinger.
- All production actions (they need your approval).

**Can it be deployed?** Yes, technically, to a Hostinger Node.js app. The next step is a **staging app**, which needs your approval.

## B. Hosting decision (Hostinger only)

| Item | Finding |
|---|---|
| Actual plan | Order `1010345655`, **`hostinger_unlimited_v6`**, active (read-only API, 29 Nov) |
| What it is | **Unlimited = renamed Business plan** (Hostinger support pages): 3 GB RAM, 2 CPU, 50 GB, Node.js websites included |
| Node.js 22 | Supported (Hostinger lists 18/20/22/24) |
| Persistent process | One long-running Node process per site; this app is designed for exactly that |
| Limits that matter | 120 s request limit (scheduler budgeted to ~90 s), no background workers (cron calls an HTTP endpoint instead), no WebSockets (not used) |
| Upgrade needed | **Probably none.** Confirm in hPanel that "Add website → Node.js app" is available on this order. |
| Verified cost | **₹0 extra** if confirmed. I couldn't read Hostinger's live pricing pages from here, so I'm not quoting a price. |
| Subdomain | `os.scapemedia.in` (free). `scapemedia.in` and `crm.scapemedia.in` stay untouched. |
| Architecture | Hostinger Node.js app (Next.js standalone, Node 22) → Supabase Postgres (Mumbai) via pooler. Hostinger cron → `POST /api/cron` every 15 minutes. |
| Open risk | **Outbound DB port access from Hostinger to Supabase isn't verified yet.** The staging test proves or disproves it in about 10 minutes. |

## C. Database security

| | |
|---|---|
| Actual tables (schema `agency`) | **32** |
| RLS enabled | **32/32** |
| Findings | 4 fixed (F1–F4); 2 low accepted (global job/error logs with a single agency) |
| Tenant isolation | 5 SQL suites pass (incl. a catalog guard that fails if any future table lacks RLS) + pilot e2e with a rival dealership |

Full table: [RLS_AUDIT.md](RLS_AUDIT.md).

## D. Integration status

| Integration | Implementation | Simulated test | Real provider test | Status |
|---|---|---|---|---|
| Anthropic | ✅ | Partial (no-key path) | ❌ | Credential-blocked |
| WhatsApp | ✅ | ✅ | ❌ | Blocked: Meta verification, token, templates |
| Resend | ✅ | ✅ | ❌ | Credential-blocked |
| Meta Ads | ✅ | Mapping unit tests | ❌ | Credential-blocked |
| Google Ads | ✅ | Mapping unit tests | ❌ | Credential-blocked (developer-token approval) |
| Razorpay | ✅ | ✅ | ❌ | Credential-blocked (test keys) |
| ElevenLabs | ✅ | ✅ | ❌ | Blocked: paid account, DLT number, legal review |

Details: [INTEGRATION_STATUS.md](INTEGRATION_STATUS.md).

## E. Test results: latest run (30 Nov 2026, fresh database, production standalone build)

| Check | Result |
|---|---|
| Migrations on an empty database | 4 applied; re-run skips all |
| Production build (standalone) | ✅ compiled, assets copied, boots, serves health/pages/CSS |
| TypeScript / ESLint | 0 errors / 0 errors |
| Unit tests | **54/54** |
| RLS suites | **5/5** (catalog, hardening, Phase 1, Growth OS, Phase 2) |
| Browser: original flows | **25/25** |
| Browser: Phase 2 (signed webhooks, consent, billing, security) | **16/16** |
| Browser: dealership pilot | **13/13** |
| Backup → restore drill | 6/6 tables match. `job_runs` differs by the 1 row the backup writes after its own dump (expected). |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Secrets in browser bundles | 0 |
| Responsive (mobile/tablet/laptop, 9 pages) | 0 page errors, 0 horizontal overflow after fixes |

## F. Security findings

- **Critical:** none.
- **High:** none.
- **Medium (open):**
  - M1: outbound DB connectivity from Hostinger unverified.
  - M2: Hostinger limits not yet observed on your account.
  - Both close on staging.
- **Medium (fixed):** F1, F2.
- **Low:**
  - In-memory rate limits.
  - Inline-style CSP.
  - No staff 2FA.
  - Global job/error logs.
  - AI prompt-injection blast radius limited to text.
- **Low (fixed):** F3, F4, duplicate leads.

Details: [SECURITY_AUDIT.md](SECURITY_AUDIT.md).

## G. Launch requirements

| What | Type | From you |
|---|---|---|
| Re-authorise the Hostinger connector, or confirm Node.js availability in hPanel | Account access | 2 minutes |
| Staging Node.js app `staging-os.scapemedia.in` | **Approval** | Yes / no |
| Resume Supabase `marketing-os` + run 4 migrations | **Approval** | Yes / no (free tier pauses when idle; Pro avoids that) |
| Create `os.scapemedia.in` + SSL | **Approval** (DNS) | Yes / no |
| `ANTHROPIC_API_KEY` | Credential | Add in hPanel env vars |
| Razorpay test keys + webhook secret | Credential | Add in hPanel env vars |
| WhatsApp: Meta Business verification, number, token, app secret, templates | Account + credential | Days (Meta review) |
| Resend key + sending-domain DNS records | Credential + **approval** (DNS) | |
| Meta Ads system-user token + the pilot's `act_` ID | Credential | |
| Google Ads developer token + OAuth (only if needed) | Credential | Days (Google review) |
| ElevenLabs + DLT number + **legal review** | Subscription + counsel | Not needed for the pilot |
| Existing CRM: does it hold real data? If yes, an export for migration | Decision | See CRM_SYSTEM_OF_RECORD.md |

## H. Deployment readiness

**READY FOR STAGING.** Production approval follows staging (Gate 6) and your answers in G.

## I. Visual proof

These are screenshots of the real app (production build, test data), all in `docs/screenshots/`:

| Requested | Screenshot |
|---|---|
| Dashboard | `01-dashboard.png`, `15-dashboard-dark.png` |
| CRM | `05-client-settings.png`, `03-pipeline-board.png` |
| Lead management | `02-leads-table.png`, `04-lead-detail.png`, `20-lead-engage-whatsapp.png`, `30-pilot-lead-booked.png` |
| AI Intelligence Center | `09-ai-center.png` |
| Marketing Command Center | `07-marketing.png` |
| Automation Studio | `10-automation-builder.png`, `11-automation-run-log.png` |
| Client portal | `16-client-portal.png`, `32-pilot-client-portal.png` |
| Reports | `14-client-report.png`, `31-pilot-report.png` |
| System monitoring | `22-system-monitoring.png` |
| Responsive | `17-mobile-dashboard.png`, `33-mobile-leads.png`, `34-tablet-leads.png` |

**Sources for hosting facts:**
- [Hostinger: parameters and limits of hosting plans](https://www.hostinger.com/support/6976044-parameters-and-limits-of-hosting-plans-in-hostinger/)
- [Hostinger: new web and cloud hosting limits](https://www.hostinger.com/support/10717644-new-web-and-cloud-hosting-limits-at-hostinger/)
- [Hostinger: add a Node.js web app](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)
- [Hostinger Node.js docs](https://docs.hostinger.com/node.js/overview)
- [Hostinger: environment variables](https://www.hostinger.com/support/how-to-add-environment-variables-during-node-js-application-deployment/)
- [Premium vs Unlimited (Business renamed)](https://www.vgraple.com/hosting/hostinger-premium-vs-business/)
- [Hostinger Node.js hosting options](https://www.hostinger.com/support/?p=8903)
