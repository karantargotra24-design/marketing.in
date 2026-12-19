# ScapeMedia Business Intelligence & Growth OS: build report

Date: 29 Nov 2026 · Branch `ccr-f9efde9b-s15aac` · Stack: Next.js 16 + TypeScript + PostgreSQL (Supabase-compatible) + Tailwind 4

## 0. What happened with the research (read first)

- **Your logged-in Chrome session was not reachable.** This build ran in a cloud container with no computer attached, so I could not open `cdwa.dealersites.in/dashboard` or `crm.vardan.ai/dashboard/voice-agents/`.
- The container's network also blocks `dealersites.in`, `cardekho.com` and `vardan.ai`.
- **Nothing below was observed inside either dashboard.** The audits use public web-search results only, and each item is marked:
  - **[public]**: stated on the company's own public pages or in press, via search.
  - **[3rd-party]**: from a third-party site.
  - **[inferred]**: my inference.
  - Paid and gated features could not be checked.
- **To do the real dashboard audit:** attach your computer to a session (Claude desktop app → Settings → Claude Code → Remote Control), and I'll walk both dashboards and update sections 1–3.

## 1. CarDekho dealer platform audit (public sources)

| Feature | What it does | Source | Recreatable? | External dependency |
|---|---|---|---|---|
| Dealer websites on a central platform | OEM-standardised dealer sites, content pulled from CarDekho's database, 360° view, one-click offers | [public] CIO Tech Outlook 2016 (dated) | Partly (we have per-client lead webhooks for any site; site builder not built) | CarDekho vehicle database (proprietary) |
| Lead management apps for sales executives | Sales staff manage enquiries on mobile | [public] CarDekho About page | **Yes, built** (CRM, pipeline, tasks, mobile layout) | None |
| Cloud sales-performance tracking | Sales tracking dashboards | [public] About page | **Yes, built** (dashboard, client report) | None |
| Call tracker | Tracks dealer calls to leads | [public] About page | **Built as a manual call log**; automatic tracking needs telephony | Telephony provider (Exotel etc.) |
| Digital marketing support (AdWords, Facebook) | Ads for dealers | [public] Dealer Solutions page | **Built**: campaign tracking, CSV import, recommendations | Meta/Google APIs for live sync |
| Tracko | Monitors and analyses marketing | [public] Dealer Solutions page | **Built**: Marketing Command Center | Same as above |
| Dealz | Clears standing inventory | [public] Dealer Solutions page | Not built (inventory module planned) | — |
| Virtual showroom (kiosk, LCD, VR) | In-store car experience | [public] Dealer Solutions page | No (hardware) | Hardware + 3D assets |
| Outsourced lead management | Enquiry-to-sale operations team | [public] About page | Process, not software; our automations + tasks support it | People |
| CRM lead sync to third parties | Lead data synced to other CRMs | [3rd-party] NeoDove integration page | **Built**: inbound webhook, outbound webhook, CSV | — |

## 2. Vardan.ai audit (public sources)

| Feature | What it does | Source | Recreatable? | External dependency |
|---|---|---|---|---|
| AI voice agents | Human-like agents handle lead intake, qualification, follow-ups | [public] vardan.ai, udyaibase | **Agent design, scripts and approval built**; live calling **not built** | Telephony + voice AI (paid) |
| AI-native CRM | Records, lead stages, custom fields, follow-up dates | [public] vardan.ai/ai-crm | **Yes, built** | None |
| Call outcomes into the record | Requirement, outcome and next action saved on the customer | [public] financial-services page | **Built**: call log with outcomes, feeds score and automations | None |
| Agent configuration + test flows | Configure fields and callbacks, test before going live | [public] vardan.ai | **Built**: voice agent config + automation dry-run | None |
| WhatsApp + email follow-up | Multi-channel follow-ups that keep context | [public] vardan.ai | **Built as automation actions**; sending needs credentials | WhatsApp Cloud API, Resend |
| Outbound campaigns | Qualification, payment reminders, no-show recovery | [3rd-party] vaami.ai (same product description, less reliable) | Partly: voice-agent purposes defined; bulk dialling not built | Telephony |
| Pricing | Custom quotes: setup + platform + per-minute + telephony | [public] vardan.ai/pricing | n/a | Market reference: ₹3–8/min [3rd-party] MNB Research |
| Call recordings and transcripts, CRM integrations | Not documented publicly | — | Unknown | — |

Sources: [CarDekho About](https://www.cardekho.com/info/about_us) · [CarDekho Dealer Solutions](http://dealersolutions.cardekho.com/) · [CIO Tech Outlook on CarDekho](https://www.ciotechoutlook.com/industry/automotive/vendor/2016/cardekho) · [Vardan AI](https://vardan.ai/) · [Vardan Platform](https://vardan.ai/platform/) · [Vardan AI CRM](https://vardan.ai/ai-crm/) · [Vardan Pricing](https://vardan.ai/pricing/) · [Vardan Financial Services](https://vardan.ai/industries/financial-services/) · [udyaibase listing](https://udyaibase.com/startups/vardan-ai) · [MNB Research pricing](https://www.mnbresearch.com/ai-voice-agent-pricing-india)

## 3. Feature comparison and what was combined

| Capability | CarDekho [public] | Vardan [public] | ScapeMedia Growth OS |
|---|---|---|---|
| Lead capture into CRM | Yes (dealer leads) | Yes | **Yes**: per-client webhook, form-encoded or JSON, CSV import |
| Pipeline / stages | Implied (enquiry → sale) | Yes | **Yes**: per-client stages, dealership template (Test drive → Booked) |
| Custom fields | Unknown | Yes | **Yes**, per client |
| Lead scoring | Unknown | AI qualification | **Yes**: explainable rule score + optional AI qualification |
| Call tracking | Call tracker | AI calls + outcomes | **Call log + outcomes**; AI calling planned |
| WhatsApp follow-up | Unknown | Yes | **Automation action** (needs credentials) |
| Marketing analytics | Tracko, ads | No | **Yes**: campaigns, CPL/CTR/ROAS, rule-based recommendations |
| Multi-client agency view | No (single dealer) | Unknown | **Yes**: core design, RLS-enforced isolation |
| Client portal + reports | Unknown | Unknown | **Yes**: white-label report + content approvals |
| AI agents for strategy, content and support | No | Voice only | **7 specialised agents** using live client data |
| Automation builder | Unknown | Workflows implied | **Yes**: trigger → conditions → actions, run log, dry-run |

Shared by both: leads into a pipeline, with follow-ups. Unique to CarDekho: inventory, dealer websites, VR showroom. Unique to Vardan: AI voice calling. Added by ScapeMedia: a multi-client agency layer, ad performance, content approvals and a client portal.

## 4. Architecture

```
Browser (mobile-first UI, light/dark)
  │  server actions / route handlers (Next.js 16, Node runtime)
  ├─ src/services   business rules: auth, scoring, automation engine, recommendations, CSV, AI
  ├─ src/integrations Anthropic SDK, WhatsApp Cloud API, Resend, signed webhooks (SSRF-guarded)
  └─ src/db         SQL via `postgres`; every user query runs as role `authenticated` with JWT claims
        │
   PostgreSQL (schema `agency`) with Row Level Security on every table
```

- **Why I replaced Supabase Auth and supabase-js with an app-owned session layer** (a documented stack change):
  - Both Supabase projects are paused, and this container can't run Supabase's auth server, so the old path could not be tested end to end.
  - The new layer runs the **same RLS policies** on any Postgres, Supabase included, by switching to the `authenticated` role per transaction.
  - Login uses scrypt password hashes and server-side sessions: random token, SHA-256 stored, HttpOnly cookie, revocable.
  - The existing Phase 1 schema, its RLS and its test are kept unchanged.
- **Multi-tenancy, enforced in the database, not just the UI:**
  - Every row carries `agency_id`. Client-owned rows also carry `client_id`.
  - A trigger refuses any cross-tenant reference (client, lead, stage, owner, campaign, agent).
  - Client logins are read-only and limited to their own client. The only write they can make is a content approval, through a vetted SQL function.
- **Tables added:**
  - Auth: `credentials`, `sessions`
  - CRM: `pipeline_stages`, `leads`, `activities`, `tasks`, `notifications`
  - Marketing: `campaigns`, `campaign_metrics`, `content_posts`
  - AI and voice: `ai_agents`, `ai_conversations`, `ai_messages`, `voice_agents`, `calls`
  - Automation: `automations`, `automation_runs`
  - Integrations: `integrations`

## 5. Feature status by module

| Module | Status | Notes |
|---|---|---|
| App shell, navigation, light/dark, mobile drawer | **Implemented and tested** | e2e: mobile + dark screenshots |
| Auth, roles (owner/member/client), sessions, rate limiting | **Implemented and tested** | wrong password, signed-out redirect, client and member restrictions, login throttling |
| Main dashboard | **Implemented and tested** | KPIs vs previous period, charts, client table, ops health, activity |
| Multi-client CRM (clients, leads, pipeline board, custom fields, tasks, timeline, import/export) | **Implemented and tested** | webhook, manual, CSV import with row errors, drag-and-drop board, CSV export |
| Lead scoring | **Implemented and tested** | unit tests + e2e (score shown with reasons) |
| AI Intelligence Center (7 agents, chats with client context, owner prompt editing) | **Implemented, partly tested: requires API credentials** | Conversations are saved; replies need `ANTHROPIC_API_KEY`. Live replies were **not tested** (no key here). |
| Voice agents + call log | **Implemented and tested** (design + manual call logging) / **requires external subscription** for live AI calls | Clearly labelled in the UI |
| Marketing Command Center | **Implemented and tested** (CSV/manual data, KPIs, recommendations) / **requires API credentials** for live Meta/Google sync | |
| Content calendar + client approvals | **Implemented and tested** | staff → client review → approve in portal |
| Automation Studio (builder, 6 templates, 5 triggers, 11 actions, run log, dry-run, scheduler) | **Implemented and tested** | Webhook/WhatsApp/email/AI steps report "skipped/failed" honestly without credentials |
| Integration Center | **Implemented and tested** | Shows Connected only after a live test passes |
| Client reporting (white-label, print/PDF) + client portal | **Implemented and tested** | |
| Settings: team, branding, audit log | **Implemented and tested** | Audit log owner-only |
| Billing / Razorpay invoicing | **Planned** | Connection test only |
| Google Ads API sync, GA4 | **Planned / requires API approval** | |
| Inventory (dealer stock), dealer website builder | **Planned** | |

## 6. Screenshots (from the production build, test data)

All screenshots are in [`docs/screenshots/`](screenshots/). Records marked "(test)" were created by the automated test; there is no invented business data.

| | |
|---|---|
| Dashboard | ![](screenshots/01-dashboard.png) |
| Leads table | ![](screenshots/02-leads-table.png) |
| Pipeline board | ![](screenshots/03-pipeline-board.png) |
| Lead detail (score, timeline, calls, tasks) | ![](screenshots/04-lead-detail.png) |
| Client settings (custom fields, webhook) | ![](screenshots/05-client-settings.png) |
| Marketing + recommendations | ![](screenshots/07-marketing.png) |
| Content calendar | ![](screenshots/08-content-calendar.png) |
| AI Center | ![](screenshots/09-ai-center.png) |
| Automation builder | ![](screenshots/10-automation-builder.png) |
| Automation run log | ![](screenshots/11-automation-run-log.png) |
| Integrations | ![](screenshots/12-integrations.png) |
| Voice agents | ![](screenshots/13-voice.png) |
| Client report | ![](screenshots/14-client-report.png) |
| Dark mode | ![](screenshots/15-dashboard-dark.png) |
| Client portal | ![](screenshots/16-client-portal.png) |
| Mobile | ![](screenshots/17-mobile-dashboard.png) |

## 7. Backend and security

- **Validation:** every write is checked with Zod on the server.
- **AI output** is shown as text only and never executed.
- **Secrets:**
  - Server environment variables only.
  - Webhook tokens can't be read by the `authenticated` role (column grant).
  - Password hashes and sessions have no API access at all.
- **Headers:**
  - CSP, HSTS (production), `X-Frame-Options: DENY`, nosniff, a strict referrer policy, and no `X-Powered-By`.
- **Abuse protection:**
  - Rate limits: 8 failed logins per 10 min, webhooks 60/min per client, AI 20/min per user, integration tests 10/min.
  - Webhook bodies are capped at 50 KB.
  - Outbound webhooks are https-only, block private and internal IPs, time out after 8 s, and don't follow redirects.
  - Cron uses a constant-time secret comparison.
- **CSV safety:** exports neutralise formula injection.
- **Audit log:** append-only, records creates, updates, exports and logins created.
- **Automations:**
  - Each automation runs in its own transaction, and every step is logged.
  - Chained events are limited to 3 levels.
  - CSV imports never fire automations, so old contacts are never messaged.

## 8. API and integration status (this environment)

| Integration | Status |
|---|---|
| Inbound lead webhook `POST /api/webhooks/leads/{token}` | **Working, tested** (JSON + form, 201/404/422/400) |
| Outbound webhooks (automation) | **Working**. The container blocks outbound DNS, so the live call failed and was logged correctly. |
| CSV import/export (leads, Meta/Google reports) | **Working, tested** |
| Scheduler `POST /api/cron` | **Working, tested** (401 without secret) |
| Health `GET /api/health` | **Working** |
| Anthropic (AI agents) | Requires `ANTHROPIC_API_KEY` |
| WhatsApp Cloud API | Requires `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` + approved templates |
| Email (Resend) | Requires `RESEND_API_KEY`, `EMAIL_FROM` |
| Meta Marketing API | Requires `META_ACCESS_TOKEN` (test only; sync planned) |
| Razorpay | Requires keys (test only; billing planned) |
| Google Ads, GA4, telephony/voice | Planned |

## 9. Test results (all run on 29 Nov 2026)

| Suite | Result |
|---|---|
| Unit tests (Vitest): scoring, automation conditions, round robin, recommendations, CSV parsing/injection, Meta header mapping, pipelines, ₹ formatting, content flow, password hashing, rate limits, env checks | **42/42 passed** |
| Database RLS tests on PostgreSQL 16: Phase 1 + new Growth OS test (cross-agency reads and writes, cross-tenant references, client read-only, private AI chats, hidden credentials and tokens, content approval function) | **2/2 passed** |
| End-to-end browser test against the **production build** (Playwright, 25 steps: login, roles, client, custom fields, team, automations, webhook, stage change, calls, notes, manual + CSV leads, board, export, Meta CSV, recommendations, content approval, AI, integrations, voice, reports, dark mode, client portal restrictions, member restrictions, mobile, no browser errors) | **25/25 passed**. See `docs/e2e-results.json` |
| TypeScript (`tsc --noEmit`) | 0 errors |
| ESLint | 0 errors |
| `npm audit --omit=dev` | 0 vulnerabilities |

**Bugs found by testing and fixed:**
- A server component passed a function child into a client modal, which crashed the Tasks page.
- The webhook ignored custom fields sent by their label.
- Successful logins counted toward the lockout.
- Chart axes landed on fractional ticks.
- Search icon padding was broken by CSS layer order.

## 10. Known limitations

- **Research was public-source only** (see section 0).
- **AI replies were not exercised live.** There was no API key in this environment.
- **Rate limits are in memory, per instance.**
- **Automations run inside the triggering request.** There is no background queue yet.
- **Live ad-platform sync and live AI calling are not built.** Today these work through CSV import and manual call logs.
- **Self-service password change and password reset are not built.** The owner sets temporary passwords.
- **Team members see all clients.** Per-client team assignment (restricting members to their own clients) is planned.

## 11. Missing credentials and dependencies

- **Required to go live:**
  - Resume Supabase `marketing-os`, or provide any Postgres.
  - Node.js hosting for the subdomain.
  - `SESSION_SECRET`, `CRON_SECRET`.
- **Optional:**
  - `ANTHROPIC_API_KEY`.
  - WhatsApp Cloud API (business verification and templates).
  - Resend plus a verified domain.
  - Meta system-user token.
  - Razorpay keys.
  - Google Ads developer token.
  - An Indian telephony provider with DLT registration, plus a voice AI subscription.

## 12. Deployment readiness

**Ready.** The production build passes the full test suite. Step-by-step instructions are in [`docs/DEPLOYMENT.md`](DEPLOYMENT.md): Supabase + Hostinger Node.js app on `os.scapemedia.in`, with one DNS record. Nothing has been deployed, and no DNS or production data was changed.

## 13. Recommended next phase (in priority order)

1. **Go live internally.** Deploy, add `ANTHROPIC_API_KEY`, and point one real client's lead forms at their webhook.
2. **WhatsApp Cloud API.** Templates for new-lead acknowledgement and test-drive confirmation: the highest ROI for dealers.
3. **Meta Lead Ads + Marketing API sync:** leads arrive instantly without Zapier, and spend/CPL sync daily.
4. **Background job queue** (Postgres-based) for automations and AI, plus shared rate limiting.
5. **Per-client team assignment, password reset and 2FA** for staff.
6. **Live AI voice calling** (Exotel/Plivo + voice AI) on top of the existing voice-agent configs and call log.
7. **Dealer inventory module.** Stock, ageing, and matching stock to leads.
8. **Razorpay invoicing** for retainers.

## Implementation log

1. Inspected the repo: an early Next.js 16 + Supabase setup (Phase 1 schema, RLS test, mock UI).
2. Tried live research. The browser session was unavailable and the sites were blocked, so I used public search.
3. Set up PostgreSQL 16 locally with a Supabase-compatible auth shim. Phase 1 RLS still passes.
4. Wrote migration `20261129000001_growth_os.sql` with RLS, tenant guards and grants, plus a new RLS test.
5. Built the data layer: per-request RLS claims, sessions, scrypt auth, rate limits, security headers.
6. Wrote the services: scoring, CSV, automation engine and templates, recommendations, content flow, AI agents (Anthropic SDK, server-side refusal fallback), WhatsApp/email/webhooks.
7. Built the UI: design tokens from the ScapeMedia brand (black, white, #E10600), Inter + Plus Jakarta Sans, and every module listed in section 5.
8. Testing: unit, RLS, then the e2e suite on dev and production builds. Fixed the bugs found and re-ran until everything was green.
9. Removed the old mock pages (content studio, onboarding) that showed fake data. Their tested services were kept.
