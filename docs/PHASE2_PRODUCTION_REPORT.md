# Growth OS: Phase 2 production readiness report

> **Phase 3 update (30 Nov 2026):**
> - Hosting is **Hostinger only**.
> - The RLS count is **32/32**, verified table by table (docs/RLS_AUDIT.md). The hardening migration fixed 4 policy findings.
> - The current status is in PRODUCTION_LAUNCH_CHECKLIST.md, INTEGRATION_STATUS.md and SECURITY_AUDIT.md.

Date: 29 Nov 2026 · Branch `ccr-f9efde9b-s15aac` · Builds on the Phase 1 MVP (see `GROWTH_OS_REPORT.md`).

**How to read the integration status:**
- **Verified (simulated):** tested end to end on the production build, with correctly signed provider webhooks generated from local test secrets and real database effects checked.
- **Live:** tested against the real provider with your credentials.

**Nothing in this report is Live.** No provider credentials were available in this session:
- The Razorpay test-key form was declined.
- Anthropic keys can't be supplied through this environment's secure form.

## 0. Step 1: independent verification of the MVP

- Branch clean and identical to the remote (`a449f41`), with no unfinished work.
- Re-ran everything before changing anything:
  - 42/42 unit tests.
  - 2/2 RLS suites.
  - 25/25 e2e on the production build.
  - All 19 page routes redirect to login when signed out; `/api/health` returns 200.
- The reported Phase 1 results are confirmed.

## 1. Updated architecture

```
Browser ── nonce CSP, HSTS, frame-deny ──► Next.js 16 (Node)
   server actions (Zod-validated, role-checked, rate-limited)
   ├─ services: leads, scoring, automation engine, messaging (WhatsApp/email policy),
   │            adsSync (Meta v26 / Google Ads v26), billing (Razorpay), voice (ElevenLabs), AI (Claude)
   ├─ webhooks: /api/webhooks/{leads/:token, whatsapp, resend, razorpay, voice}  (HMAC-verified, fail-closed)
   ├─ /api/cron (automations every call, ad sync ≤ every 6h, session cleanup) → agency.job_runs
   ├─ /api/health (public up/down; detailed with HEALTH_TOKEN)
   └─ log → JSON stdout + agency.error_events (secrets redacted)
PostgreSQL / Supabase, schema "agency", RLS on every table
   + messages, ad_insights, sync_runs, billing_plans, client_subscriptions, invoices, billing_events, job_runs, error_events
```

**New migration:** `20261130000001_phase2_integrations.sql`. It is additive only (no drops, no data rewrites), and every new table has RLS and tenant guards.

## 2. Integration status

| Integration | What's implemented | Status |
|---|---|---|
| **Anthropic (7 agents + lead qualification)** | Server-side SDK, client context, refusal fallback, per-user rate limit, token/latency logging, owner AI-usage view (aggregate only; chats stay private) | **Implemented, not live.** Needs `ANTHROPIC_API_KEY` as an environment variable. Never exercised with a real key. |
| **WhatsApp Cloud API (Graph v26)** | Outbound template + session text, inbound webhook (verify handshake, `X-Hub-Signature-256`), lead create/attach, STOP/START, forward-only delivery statuses, idempotent | **Verified (simulated).** Outbound sending never reached Meta (no token): attempts are logged as *skipped*. |
| **Policy enforcement** | Template messages require opt-in, free text only inside the 24h window, opt-out always wins, consent changes need a source and are audited | **Verified** (unit + e2e) |
| **Email (Resend)** | Send with one-click unsubscribe (RFC 8058 headers + signed link), Svix-verified webhook, bounce/complaint → auto opt-out | **Verified (simulated)** for webhooks and unsubscribe. Sending not live. |
| **Meta Marketing API v26** | Daily ad-level insights → ad set + campaign rollups, leads/purchases without double counting, paging, sync_runs log, "Sync now" | **Implemented + mapping unit-tested.** Not live (needs `META_ACCESS_TOKEN`). |
| **Google Ads API v26** | OAuth refresh → `searchStream` GAQL (campaign / ad group / ad × day), micros → ₹ | **Implemented + mapping unit-tested.** Not live (needs developer token + OAuth). |
| **CSV import** | Unchanged fallback | **Verified** (regression e2e) |
| **Razorpay** | Plans, subscriptions, payment-link invoices, signed + idempotent webhooks (`X-Razorpay-Event-Id`), portal access gating, manual mark-paid fallback | **Verified (simulated)** for webhooks and gating. API calls not live: start with `rzp_test_` keys. |
| **Voice (ElevenLabs Agents + Twilio/SIP)** | Outbound call API, consent + Ready-agent + calling-hours checks, post-call webhook → transcript, summary, outcome + human hand-off task | **Verified (simulated)** for the webhook. Calling not live (paid ElevenLabs + telephony account needed). |

**Research notes** (sources at the end):
- Meta Graph and Marketing API **v26.0** is current (July 2026); v21 is removed January 2027. The version is configurable through `META_GRAPH_BASE`.
- Google Ads API **v26** is current (October 2026); configurable through `GOOGLE_ADS_API_VERSION`.
- ElevenLabs' outbound endpoint `/v1/convai/twilio/outbound-call` is confirmed by several sources.
- Public sources disagree on the ElevenLabs signature prefix (`v0` vs `v1`). The verifier accepts either; confirm against one real delivery.
- TRAI: I could not confirm a statutory calling-hours rule or the final wording on AI-voice consent. The default window is a conservative 10:00–19:00 IST and consent is mandatory. **Get legal advice before enabling AI calls.**

## 3. Test results (production build, fresh database)

| Suite | Result |
|---|---|
| Unit (Vitest): +12 new (5-provider signature verification, WhatsApp/voice/billing policies, Meta/Google mapping + rollup, production env guard) | **54/54** |
| Database isolation (Postgres 16): Phase 1, Growth OS, **new Phase 2** (messages, ad insights, invoices, subscriptions, job/error logs, owner-only AI usage, cross-agency plan guard) | **3/3** |
| Regression e2e (Phase 1 flow, under the new nonce CSP) | **25/25** |
| Phase 2 e2e: nonce CSP; WhatsApp handshake, bad signatures, signed inbound, dedup, 24h window, skipped send, STOP, forward-only statuses; consent source rule; Resend bounce; ElevenLabs transcript + hand-off; billing + Razorpay paid + duplicate event; portal gating; password change revoking other sessions; scheduler → job_runs; detailed health only with token; no CSP violations | **16/16** |
| Backup → restore drill | Row counts match on every table checked |
| TypeScript, ESLint | 0 errors |
| `npm audit --omit=dev` | 0 vulnerabilities |

Evidence: `docs/e2e-results.json`, `docs/e2e-phase2-results.json`, `docs/screenshots/`.

**Found and fixed during this phase:**
- Backup bug: `pg_dump --schema` combined with `--table` silently dropped all data. Caught by the restore drill.
- Engage tab label.
- Lint purity issues.
- Three test-selector ambiguities created by the new UI.

## 4. Security audit

| Area | Status |
|---|---|
| Authentication | scrypt hashes, server-side revocable sessions (SHA-256 token hashes, HttpOnly, SameSite=Lax, Secure on https), 8-failure lockout per IP + email. **New:** self-service password change (12+ chars) that signs out other devices; session list with "sign out other devices"; expired sessions purged by cron. |
| Authorization | Role checks in every server action, plus RLS in the database. Members can't touch plans, integrations or logs; clients are read-only except approving content. |
| Multi-tenant isolation | RLS on all 32 tables, cross-tenant reference triggers (now including billing plans), 3 rollback-only test suites. |
| API security | Webhooks: HMAC on the raw body, timing-safe compare, timestamp tolerance (Svix 5 min, ElevenLabs 30 min), **fail closed (503) when unconfigured**, size limits, idempotency. Cron and health use bearer tokens with constant-time compare. Outbound webhooks are SSRF-guarded. |
| Rate limits | Login, lead webhook, WhatsApp/email sends (30/min per user), AI (20/min), AI calls (10/min), ad sync (3 per 10 min per client), integration tests. In memory, per instance (see Deployment). |
| CSRF | Server actions use Next.js origin checking + SameSite cookies. The only cookie-authenticated GET (CSV export) has no side effects. Unsubscribe is a signed link. |
| XSS | React escaping throughout; no `dangerouslySetInnerHTML` or `eval`. **New: per-request nonce CSP with `strict-dynamic`** (no `unsafe-inline` scripts), verified with zero violations in e2e. |
| Security headers | CSP (nonce), HSTS, `X-Frame-Options: DENY`, nosniff, Referrer-Policy, Permissions-Policy, no `X-Powered-By`. |
| Secret exposure | Grep scan found no keys or tokens in source and no `NEXT_PUBLIC_` secrets. Webhook tokens and password hashes are unreadable by API roles. Logs redact secret-like keys. `.env.local` is git-ignored. **New:** production boot is refused with dev secrets or http `APP_URL`. |
| Dependencies | 0 known vulnerabilities in production dependencies. |
| Backups | `scripts/backup.sh` + verified restore; strategy in DEPLOYMENT.md §7. |
| Residual risks | Rate limits aren't shared across instances. Style CSP keeps `unsafe-inline` (style attributes only, no user CSS). There's no 2FA for staff yet. AI prompt injection from lead text is limited to text output: agents never execute actions. |

## 5. Deployment readiness

**Ready to deploy, pending your decisions.**
- `os.scapemedia.in` is free, and DNS is in your Hostinger account.
- *Corrected in Phase 3:* the plan `hostinger_unlimited_v6` is Hostinger's **Unlimited** plan, the renamed Business plan, which **includes Node.js**. Hosting is Hostinger-only; see DEPLOYMENT.md.
- The Supabase project needs resuming.
- Full procedure, rollback and monitoring are in [`DEPLOYMENT.md`](DEPLOYMENT.md).

**Overlap warning:** `crm.scapemedia.in` already hosts a separate "ScapeMedia CRM". Pick one system of record before launch.

## 6. Remaining external dependencies (you need to provide)

| Need | For | Effort / cost |
|---|---|---|
| Resume Supabase `marketing-os` | Database | Free tier OK to start |
| Hostinger Node.js app on the existing Unlimited plan + DNS approval | Go-live | Likely ₹0 extra (confirm in hPanel) |
| `ANTHROPIC_API_KEY` (as an env var) | AI agents | Pay per use |
| Meta Business verification, WhatsApp number, system-user token, approved templates, app secret | WhatsApp | Days for verification; Meta per-conversation fees |
| Resend account + domain DNS (SPF/DKIM) | Email | Free tier available |
| Meta system user with `ads_read` | Ads sync | Free |
| Google Ads developer token (Basic access) + OAuth client | Google sync | Approval takes days |
| Razorpay test keys, then live keys + webhook secret | Billing | Standard Razorpay fees |
| ElevenLabs Agents plan + Twilio/SIP number (DLT-registered for India) + legal review | AI calling | Paid |

## 7. Screenshots

All in `docs/screenshots/`:
- **Phase 1:** `01`–`17`.
- **New in Phase 2:**
  - `20-lead-engage-whatsapp.png`: the Engage panel with consent and window state, the message log, and an honest "skipped".
  - `21-billing.png`
  - `22-system-monitoring.png`
  - `23-integrations-phase2.png`: provider webhook URLs and status.

## 8. Production launch checklist

- [ ] Decide: Growth OS vs the existing `crm.scapemedia.in` as the system of record.
- [ ] Merge this branch; choose hosting (§2 of DEPLOYMENT.md).
- [ ] Resume Supabase → backup → `db:migrate` → `db:bootstrap` the owner with a strong password.
- [ ] Set the required env vars (+ `HEALTH_TOKEN`); confirm the app starts (the production guard passes).
- [ ] **Approve and add** the `os` DNS record; issue SSL.
- [ ] Cron every 15 minutes; uptime monitor on detailed health.
- [ ] Add `ANTHROPIC_API_KEY`; ask one question to each of the 7 agents; check Settings → System → AI.
- [ ] Razorpay **test** keys + webhook → create a ₹1 payment link → pay in test mode → confirm the invoice flips to paid; then switch to live.
- [ ] WhatsApp: verify the webhook, send an approved template to your own number, reply, check the delivered/read statuses and the inbound lead.
- [ ] Resend: verify the domain, send to yourself, confirm unsubscribe works.
- [ ] Map one client's Meta ad account → "Sync now" → compare spend with Ads Manager.
- [ ] AI calling only after legal review, a Ready agent and consent capture on forms.
- [ ] Daily `scripts/backup.sh` off-site; first restore drill.
- [ ] Delete the "(test)" records if you ever run the e2e suite against production.

**Sources:**
- [Meta Graph API v26.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version26.0)
- [Introducing Graph/Marketing API v26](https://developers.facebook.com/blog/post/2026/07/29/introducing-graph-api-v26-and-marketing-api-v26/)
- [WhatsApp status webhook reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status)
- [Verify WhatsApp webhooks (Hookdeck)](https://hookdeck.com/webhooks/whatsapp/verify)
- [Google Ads API v26 announcement](https://developers.google.com/ads/blog/posts/2026/10/announcing-v26-of-google-ads-api)
- [Google Ads API release notes](https://developers.google.com/google-ads/api/docs/release-notes)
- [ElevenLabs post-call webhooks](https://elevenlabs.io/docs/eleven-agents/workflows/post-call-webhooks)
- [agent-phone-kit (ElevenLabs outbound + signed webhooks)](https://github.com/woodbeary/agent-phone-kit)
- [Hostinger Node.js hosting options](https://www.hostinger.com/support/?p=8903)
- [Hostinger: best Node.js hosting](https://www.hostinger.com/in/tutorials/best-node-js-hosting/)
- [TRAI PR 111/2026](https://www.trai.gov.in/sites/default/files/2026-08/PR_No111of2026.pdf)
- [TRAI on 140/1600 series (Outlook Business)](https://www.outlookbusiness.com/news/phone-calls-from-1600-number-series-cannot-be-blocked-dnd-app-can-block-calls-from-140-series-trai)
- [Bar & Bench on TRAI and AI telemarketing](https://www.barandbench.com/view-point/trais-crackdown-on-spam-calls-and-ai-driven-telemarketing)
