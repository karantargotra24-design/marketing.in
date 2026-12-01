# Integration audit (Phase 1)

**Date:** 30 Nov 2026 · **Branch:** `ccr-f9efde9b-s15aac` @ `25ebd3a` (clean, in sync with origin) · **Staging:** https://engaged-slateblue-quetzal-61.hostingersite.com

**Sources read:**
- `src/integrations/catalog.ts`: the 11 cards, their statuses and the connection tests.
- `src/integrations/{state,channels,safeFetch,anthropic}.ts`
- `src/app/(app)/integrations/{page,actions,TestButton}.tsx`
- `src/services/{messaging,adsSync,billing,voice,aiService,automationEngine}.ts`
- `src/app/api/webhooks/*`, `src/app/api/cron/route.ts`
- `.env.example`, migrations (`agency.integrations`), unit and e2e tests.

**Staging credentials (Hostinger env, names only):**
- Present: `APP_URL`, `SESSION_SECRET`, `CRON_SECRET`, `HEALTH_TOKEN`, `DATABASE_URL`.
- **No provider credentials exist.**

## The 11 integrations (as defined in the app)

| # | Integration | Purpose | Current status (staging) | Existing implementation | Required credentials and permissions | API docs | Connection test (before this phase) | Missing functionality found |
|---|---|---|---|---|---|---|---|---|
| 1 | Inbound lead webhook | Websites/Zapier/Make POST leads into the CRM | **Built in · working** (verified live in Phase 6) | `/api/webhooks/leads/[token]`: per-client 256-bit token, validation, scoring, assignment, task | None | — | n/a (own feature) | None |
| 2 | CSV import / export | Import leads and Meta/Google Ads exports; formula-safe export | **Built in · working** (verified live in Phase 6) | Leads import/export, ads report import | None | — | n/a | None |
| 3 | Outbound webhooks | Automation action POSTs lead data to any HTTPS URL | **Built in** (verified locally only) | `sendWebhook`: SSRF guard, 8 s timeout, no redirects, optional HMAC signature | Optional `OUTBOUND_WEBHOOK_SECRET` | — | None | **No way to send a test request**; never verified live |
| 4 | Anthropic Claude | AI Center agents, AI lead qualification | Credentials required | `chat()` via SDK with error mapping | `ANTHROPIC_API_KEY` | docs.claude.com | Official SDK: `models.retrieve` + free `countTokens` (1 Dec: also catches an account with no credits) | Done: credential-change detection, periodic re-check, test-version re-check |
| 5 | WhatsApp Business (Cloud API) | Template/session messages, inbound leads, delivery statuses | Credentials required | Send (opt-in, STOP, 24 h window), signed inbound webhook, verify handshake | `WHATSAPP_TOKEN` (system user, `whatsapp_business_messaging`), `WHATSAPP_PHONE_NUMBER_ID`, `META_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_INBOUND_CLIENT_ID` | developers.facebook.com/docs/whatsapp/cloud-api | GET phone number (good) | Ignores missing webhook secrets; no expired-token (code 190) message |
| 6 | Email (Resend) | Lead/automation email, unsubscribe, delivery/bounce events | Credentials required | Send with List-Unsubscribe, signed (Svix) webhook | `RESEND_API_KEY`, `EMAIL_FROM` (verified domain), `RESEND_WEBHOOK_SECRET` | resend.com/docs | GET `/domains` | **Bug:** Resend's recommended *sending-only* key gets 401 `restricted_api_key` on `/domains`, so a valid key showed "Test failed". The test doesn't check that the `EMAIL_FROM` domain is verified |
| 7 | Meta Ads (Marketing API v26) | Daily insights sync per client ad account | Credentials required | Paged insights sync, mapping, CSV fallback | `META_ACCESS_TOKEN` (system user, `ads_read` on client ad accounts) | developers.facebook.com/docs/marketing-api | GET `/me` | **Weak:** passes for any valid token, even one without `ads_read` or any ad account |
| 8 | Google Ads API v26 | Daily campaign/ad metrics via searchStream | Credentials required | OAuth refresh per sync, searchStream mapping | Developer token (Basic access), OAuth client ID/secret, refresh token (`adwords` scope), optional MCC ID | developers.google.com/google-ads/api | OAuth refresh only | **Weak:** never calls the Ads API, so a bad or unapproved developer token still showed "Connected" |
| 9 | Razorpay | Plans, subscriptions, payment-link invoices, webhooks | Credentials required | Plans/subscriptions/links, signed idempotent webhook | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | razorpay.com/docs/api | GET `/payments?count=1` (good) | Doesn't show test vs live mode; ignores a missing webhook secret |
| 10 | Voice AI (ElevenLabs Agents) | Consent-checked outbound AI calls, post-call webhook | Credentials required | Outbound call, signed post-call webhook, hand-off task | `ELEVENLABS_API_KEY`, `ELEVENLABS_PHONE_NUMBER_ID`, `ELEVENLABS_WEBHOOK_SECRET` | elevenlabs.io/docs | GET `/v1/user` | **Weak:** needs `user_read`, which calling keys may lack (false failure). Never checks the phone number ID |
| 11 | Google Analytics 4 | Website traffic in client reports | **Planned** | None | `GA4_PROPERTY_ID`, service account JSON | developers.google.com/analytics/devguides/reporting/data | None | Not built: it's a new feature (report data), not a connection |

### Classification
- **Genuinely built in (no credentials):**
  - Inbound lead webhook
  - CSV import/export
  - Outbound webhooks
- **Need credentials (implemented, testable):**
  - Anthropic
  - WhatsApp
  - Email (Resend)
  - Meta Ads
  - Google Ads
  - Razorpay
  - Voice (ElevenLabs)
- **Planned only:** Google Analytics 4.

### Cross-cutting gaps
1. **Agency Admin view:** the `agency.integrations` RLS is owner-only, so an Agency Admin saw every configured integration as "not verified".
2. **Stale results:** no detection when credentials change after a passing test. A stale "Connected" could survive a credential swap.
3. **Expiry:** no periodic re-verification, so an expired or revoked token was only noticed when a send or sync failed.
4. **Error messages:** failures showed only `HTTP 401` etc. There was no clear text for an expired token, a missing permission, rate limits or a provider outage, and no redaction safeguard on provider messages.
5. **UI wording:** "Test failed" instead of "Connection failed"; "Switch off/on" instead of disconnect/reconnect. Setup instructions were one line, with no step-by-step guide.

### Webhooks (all fail closed without secrets, verified live in Phase 6)

| Route | Verification |
|---|---|
| `/api/webhooks/whatsapp` | `X-Hub-Signature-256` (HMAC with `META_APP_SECRET`) + verify-token handshake |
| `/api/webhooks/resend` | Svix signature (`RESEND_WEBHOOK_SECRET`) |
| `/api/webhooks/razorpay` | `X-Razorpay-Signature` (HMAC), idempotent event IDs |
| `/api/webhooks/voice` | ElevenLabs HMAC signature (`ELEVENLABS_WEBHOOK_SECRET`) |
| `/api/webhooks/leads/[token]` | 256-bit per-client token |

### API versions (checked against official sources, Nov 2026)
- **Meta:** Graph/Marketing API **v26.0** (released 29 Jul 2026) is current. The app uses v26.0.
- **Google Ads API:** **v26** (announced 14 Oct 2026; v26.2 on 11 Nov). The app uses `v26`.

## Addendum (30 Nov 2026, later): 12 cards now
- **Meta Lead Ads** (new card): signed leadgen webhook and Graph lead retrieval.
- **Google Analytics 4**: built; no longer Planned.
- **Outbound webhooks**: now requires a signing secret, and shows "Credentials required" without one.
- **Credential changes:** every credentialed card is re-tested automatically within 15 minutes of a change, and daily.
