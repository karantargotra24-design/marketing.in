# Integration status

Date: 30 Nov 2026.

**Legend:**
- **Simulated:** exercised end to end on the production build, using correctly signed requests made with *local test secrets*.
- **Real provider:** an authenticated request was made to the provider and its response verified.

**No real-provider test has been possible yet.** No provider credentials are configured. You declined the Razorpay test-key form, and Anthropic keys can only be added as an environment variable.

| Integration | Implementation | Simulated test | Real provider test | Status |
|---|---|---|---|---|
| **Anthropic** (7 agents, AI lead qualification) | ✅ Official SDK, `claude-opus-5-5`, refusal fallback, per-user rate limit, token/latency logging, owner usage view, client context loaded under the user's RLS | Partial: conversations save; replies blocked with an honest "requires credentials" notice | ❌ Not tested | **Blocked: needs `ANTHROPIC_API_KEY`** |
| **WhatsApp Cloud API** (Graph v26) | ✅ Templates and session text; opt-in, STOP and 24h-window enforcement; inbound webhook creates/attaches leads; forward-only delivery status; idempotent | ✅ Handshake, bad signatures, inbound, dedupe, STOP, statuses, policy, pilot follow-up (logged as skipped) | ❌ Not tested | **Blocked: needs Meta Business verification, number, token, app secret, approved templates** |
| **Resend** | ✅ Send with one-click unsubscribe; Svix-verified webhooks; bounce/complaint → suppression (`email_opted_out_at`) | ✅ Bounce suppression, bad-signature rejection | ❌ Not tested | **Blocked: needs `RESEND_API_KEY`, verified domain, webhook secret** |
| **Meta Ads** (Marketing API v26) | ✅ Ad-level daily insights → ad set and campaign rollups; leads/purchases without double counting; paging; sync log; "Sync now"; 90 s-budgeted scheduler | Mapping unit-tested; CSV fallback e2e-tested | ❌ Not tested | **Blocked: needs a system-user token with `ads_read` + ad account IDs** |
| **Google Ads** (API v26) | ✅ OAuth refresh → `searchStream` GAQL (campaign / ad group / ad × day), micros → ₹ | Mapping unit-tested | ❌ Not tested | **Blocked: needs developer token (Basic access), OAuth client + refresh token** |
| **Razorpay** | ✅ Plans, subscriptions, payment links, signed + idempotent webhooks, portal gating, manual mark-paid fallback | ✅ Paid webhook, duplicate event, bad signature, portal gate | ❌ Not tested | **Blocked: needs `rzp_test_` keys + webhook secret (test mode first)** |
| **ElevenLabs** (Agents + Twilio/SIP) | ✅ Outbound call API; consent + Ready agent + 10:00–19:00 IST checks; post-call transcript, outcome and human hand-off task | ✅ Transcript, hand-off task, bad signature; policy unit-tested | ❌ Not tested | **Blocked: paid account + DLT-registered number + legal review (TRAI)** |
| Inbound lead webhook (built in) | ✅ JSON/form, consent capture, duplicate merge | ✅ | n/a (our own endpoint) | **Working** |
| CSV import/export (built in) | ✅ Duplicate merge, formula-safe export | ✅ | n/a | **Working** |

## Integration Center (Phase 4): honest statuses and on/off control

Integrations → each card shows one status, derived from server environment plus the last live test. Credentials alone never count as a connection.

| Status | Meaning |
|---|---|
| Built in · working | Our own feature (lead webhook, CSV, outbound webhooks) |
| Credentials required | None of the required server variables are set |
| Configuration incomplete | Some, but not all, required variables are set |
| Not connected · run a test | All variables set; no live test yet |
| Test failed | The last read-only call to the provider failed (error shown) |
| Connected | The last read-only call to the provider succeeded (time of last success shown) |
| Disabled | Switched off by the Super Admin |

- **Test connection:** Super Admin only, rate-limited. Makes a real **read-only** call (e.g. Razorpay `GET /payments?count=1`, Resend `GET /domains`); nothing is sent or charged.
- **Switch off/on:** Super Admin only, audited. When off, every path that would use the provider skips with a clear reason, and credentials stay untouched:
  - WhatsApp and email sends (logged as skipped),
  - AI replies and qualification,
  - voice calls,
  - Meta/Google ads sync (sync run logged as skipped),
  - Razorpay plan, subscription and invoice links (invoices are saved locally instead).
- **Every integration is optional.** With none configured, the full CRM, CSV import/export, lead webhook, tasks, automations (non-messaging steps), reports and client portal all work. Verified: all 4 browser suites run with zero provider credentials.

**Live status on 30 Nov 2026:** no provider credentials are configured on staging, so every provider honestly shows **Credentials required**. No real-provider test has been run, and none is claimed.

## Phase 6 re-check (30 Nov 2026, live staging)

| Integration | Exists in code? | Credentials on staging | Live status shown | Real-provider test |
|---|---|---|---|---|
| Meta Ads (Marketing API) | ✅ sync + CSV import | None | Credentials required | Not possible |
| Facebook Pages (organic) | ❌ Not implemented | — | — | — |
| Instagram (organic) | ❌ Not implemented | — | — | — |
| WhatsApp Business (Cloud API) | ✅ | None | Credentials required | Not possible |
| Google Ads API | ✅ sync + CSV import | None | Credentials required | Not possible |
| Google Analytics 4 | ❌ Planned only (card shows "Planned") | — | Planned | — |
| Email (Resend) | ✅ | None | Credentials required | Not possible |
| Payments (Razorpay) | ✅ | None | Credentials required | Not possible |
| Anthropic (AI) | ✅ | None | Credentials required | Not possible |
| ElevenLabs (voice) | ✅ | None | Credentials required | Not possible |
| Webhooks: inbound lead (built in) | ✅ | n/a | Built in · working | **Verified live** (lead created, scored, assigned) |
| Webhooks: provider inbound | ✅ | No secrets | — | **Fail closed live** (503/403) |
| Outbound webhooks (to Zapier/Make/your server) | ✅ automation action | Optional signing secret | Built in | Verified locally |
| Third-party CRM sync (HubSpot, Zoho …) | ❌ Not implemented (outbound webhooks can feed them) | — | — | — |

- **Live:** the core suite asserted **nothing shows Connected** without a passed live test. The auth suite switched WhatsApp **off → Disabled → on** live.
- **No real message, email, payment, ad change or call was made.**

## How to bring each one live (in this order for the pilot)

1. **Anthropic:**
   1. Add `ANTHROPIC_API_KEY` in Hostinger's environment variables.
   2. Redeploy.
   3. Integrations → Test connection.
   4. Ask each agent one question.
   5. Check Settings → System → AI.
2. **WhatsApp:**
   1. Finish Meta Business verification.
   2. Add the number and create a system-user token.
   3. Submit templates (e.g. `creta_offer_followup`).
   4. Set the webhook to `https://os.scapemedia.in/api/webhooks/whatsapp`.
   5. Message your own number first.
3. **Razorpay (test mode):**
   1. Add the `rzp_test_` keys and webhook secret.
   2. Create a ₹1 payment link.
   3. Pay with test credentials.
   4. Check the invoice changes to paid.
4. **Resend:**
   1. Verify the `scapemedia.in` sending domain (DNS TXT records; **needs your approval**).
   2. Send to yourself and test unsubscribe.
5. **Meta Ads:** map the pilot's `act_` ID, "Sync now", then compare spend with Ads Manager.
6. **Google Ads:** only if the pilot runs Google; developer-token approval takes days.
7. **ElevenLabs:** last, after legal review.
