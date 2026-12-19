# Integration test report

**Date:** 30 Nov 2026 · **Deployed:** `876a3c1` on staging · **Provider credentials on staging:** none (checked by name in Hostinger)

## Checklist (updated 1 Dec 2026, deployed `ad9c87f`)

| Integration | Status | Evidence / next step |
|---|---|---|
| Inbound lead webhook | ✅ Connected and verified (built in) | Live (Phase 6) |
| CSV import / export | ✅ Connected and verified (built in) | Live (Phase 6) |
| Outbound webhooks | ✅ **Connected and verified** | Live signed self-test passed 15:54 UTC; 6 live signature tests passed (below) |
| Anthropic Claude | ❌ **Connection failed: account has no credits** | 1 Dec: key valid and `claude-opus-5-5` available, but the free Messages API check (token count) returns "credit balance is too low". AI replies can't run until credits are added (your purchase) |
| Razorpay (test mode) | ⏳ **Credentials required: next** | Test-mode keys + webhook secret |
| Email (Resend) | ⏳ Credentials required | Needs domain DNS (your approval) |
| Meta Ads | ⏳ Credentials required | — |
| Google Ads | ⏳ Credentials required | Basic-access review takes days |
| WhatsApp | ⏳ Credentials required | Meta business verification |
| Voice (ElevenLabs) | ⏳ Credentials required | Legal review before real calls |
| Meta Lead Ads (new) | ⏳ Credentials required | Signed webhook flow verified locally end to end (mock Graph API); live endpoint fails closed (503/403) |
| Google Analytics 4 (new) | ⏳ Credentials required | Built 30 Nov; JWT accepted by Google's live token endpoint (`invalid_grant` for a throwaway key); 11 unit tests |

**Connected via a live provider test:** outbound webhook signing. **Connection failed: Anthropic (no credits on the account; the key itself is valid).** Implementation incomplete: none.

### Provider 1: Anthropic: stronger test (live, 1 Dec 2026)
The 30 Nov test only checked that the model exists. The test now uses the official SDK and also calls the free token-count endpoint, which proves the Messages API accepts requests from this account.

| Check | Result |
|---|---|
| `GET /v1/models/claude-opus-5-5` | ✅ 200: key valid, model available |
| `POST /v1/messages/count_tokens` (free, no tokens billed) | ❌ 400 "Your credit balance is too low to access the Anthropic API" |
| Meaning | The AI Center and AI lead qualification **cannot generate replies** until credits are added in console.anthropic.com → Billing |
| App message | Shown as **Connection failed** with that exact fix (unit test added). Previously this would have been a raw "HTTP 400" |
| Re-check | Test-logic changes now bump a per-provider test version, so the scheduler re-tests stored results on the next 15-minute tick (no waiting for the daily run) |

### Provider 1: Anthropic (live, 30 Nov 2026)
| Check | Result |
|---|---|
| Staging variables | 7 present (names only): the original 5 untouched, plus `ANTHROPIC_API_KEY` and `OUTBOUND_WEBHOOK_SECRET`. The variable list was not replaced through the API |
| App restart / health | Owner's Save and redeploy build completed; `/api/health` ok, db up |
| Authentication | ✅ `GET /v1/models/claude-opus-5-5` → 200 |
| Model available | ✅ Claude Opus 5.5 (`claude-opus-5-5`), the model the app uses |
| Paid generation | None sent (metadata lookup only) |
| Integration Center | ✅ **Connected**, last successful test recorded with timestamp |
| Secret exposure | ✅ Key not in page HTML, results, logs or audit entries (only pass/fail + plain-language detail are stored) |
| Stale-credential detection (live, safe) | ✅ The stored fingerprint on the **test workspace's** status row was changed to simulate a rotated key (real key untouched) → card showed "Not verified · Credentials changed since the last test" → a re-test restored Connected |
| Error handling | 401 / 403 / 404 (model unavailable) / 429 / 529 / network mapped to plain language (unit tests; the real 401 response was seen earlier with a fake key) |

### Outbound webhook signing (live, 30 Nov 2026)
| Test against `/api/webhooks/outbound-verify` | Result |
|---|---|
| Valid signature | ✅ 200 `verified: true` |
| Payload tampered after signing | ✅ 401 `bad_signature` |
| Wrong secret | ✅ 401 `bad_signature` |
| Timestamp 10 minutes old (validly signed) | ✅ 401 `expired` |
| No signature headers (unsigned) | ✅ 401 `missing_headers` |
| Malformed timestamp | ✅ 401 `bad_timestamp` |
| App's own signed send (Send test webhook) | ✅ "Signed sample verified by the built-in receiver (HTTP 200)" |
| Unsigned sending possible? | ❌ No: `sendWebhook` refuses without a 32+ character secret (unit tests) |
| Secret in any response / page | ✅ Never |

### Scheduler (verified live)
- **Daily re-check:** `integrations.verify` ran on staging at 15:15:04 UTC on 30 Nov, succeeded in 179 ms and was recorded in `agency.job_runs`. The result was empty because nothing is configured yet.
- **No duplicates:** Hostinger has exactly **one** cron job (`*/15 * * * *` → `/api/cron`). Since `4c6459e`, periodic jobs are claimed under a transaction advisory lock, so overlapping calls can't run them twice. A failed run releases its claim.
- **Stale results on credential change:** the HMAC fingerprint is verified locally (rotated key → "Not verified · Credentials changed") and in unit tests. It will be re-verified live once a real key exists.

### Outbound webhook signing
| Check | Result |
|---|---|
| No secret: automations send nothing; Send test refused (button disabled) | ✅ Unit tests + local UI |
| HMAC over the exact bytes; valid signature verifies | ✅ Unit test (independent HMAC computation) |
| Tampered body, wrong secret, missing headers, >5-minute-old timestamp, malformed timestamp | ✅ All rejected (unit tests) |
| Secret never in the request or the response | ✅ Unit test; receiver echoes nothing |
| Live receiver without a secret | ✅ 503 "Signing secret not configured" |
| Live signed self-test + live invalid-signature requests | ⏳ After you add `OUTBOUND_WEBHOOK_SECRET` |

## What was tested

### Unit tests: `src/integrations/providerTests.test.ts` (28 tests, mocked provider responses)

| Scenario | Providers covered |
|---|---|
| Valid credentials → Connected, read-only (GET) request, correct auth headers | All 7 |
| Invalid / expired / revoked credentials | Anthropic 401; Meta 190/463 (expired); Google `invalid_grant`; Razorpay 401; Resend invalid key |
| Missing permission | Meta code 200; Meta token with no ad accounts; Google `DEVELOPER_TOKEN_NOT_APPROVED`; ElevenLabs `missing_permissions` |
| Rate limits | Anthropic 429; Meta code 17 |
| Provider outage | Anthropic 529; Razorpay 503: retried once, then reported |
| Network failure | ElevenLabs: retried once, then reported |
| Wrong resource ID | ElevenLabs phone number 404 |
| False-failure fix | Resend sending-only key (`restricted_api_key`) is accepted |
| Config errors | Bad `EMAIL_FROM`; Resend domain pending; missing variables (provider not called) |
| Secret safety | A provider message echoing the key is redacted; token-shaped strings are redacted; the fingerprint changes on rotation and contains no secret |

Full unit suite: **82/82** · typecheck 0 errors · lint 0 errors (7 old warnings) · production build ✅.

### Local, production build, real provider APIs, fake credentials

Some hosts were reachable from the sandbox; the rest were blocked by its egress proxy.

| Provider | Real response shown in the UI |
|---|---|
| Anthropic | "Anthropic rejected the credentials (invalid, expired or revoked): invalid x-api-key" → **Connection failed** |
| Google Ads | "Google OAuth client ID/secret is wrong or not allowed for this refresh token." → **Connection failed** |
| WhatsApp, Resend, Meta, Razorpay, ElevenLabs | Host blocked by the sandbox, so this tested the real **network-failure** path: "Could not reach … Try again shortly." |
| All | **0** fake secrets in the page HTML; **0** shown as Connected |

**Other local checks:**
- **Credential rotation:** after rotating the key, Anthropic showed "Not verified · Credentials changed since the last test". Unchanged providers kept their result.
- **Disconnect:** status "Disconnected", Test button disabled.
- **Reconnect:** re-tested automatically, showing the real failure again.
- **Suites:** auth e2e 27/27 (incl. Disconnect/Reconnect) and core e2e 25/25.

### Live on staging (`876a3c1`)

These ran in an isolated temporary test workspace, deleted afterwards.

| Check | Result |
|---|---|
| Status counts match reality | ✅ 3 built in, 7 credentials required, 1 planned, 0 connected, 0 failed |
| Missing variables listed and Test disabled when credentials are missing | ✅ 7/7 cards |
| Setup instructions show real webhook URLs | ✅ (WhatsApp, Razorpay checked) |
| Outbound webhook SSRF guard | ✅ `127.0.0.1` and `localhost` refused |
| Outbound webhook delivery | ✅ "Delivered to httpbin.org (HTTP 200), unsigned". Only the host is stored, never the URL path |
| Agency Admin view | ✅ Sees the verified status; no test/disconnect controls |
| Secret exposure | ✅ None of the 5 server secrets in the page HTML |
| Mobile | ✅ No horizontal overflow (iPhone 13) |
| Console / page errors | ✅ 0 |
| Webhooks fail closed | ✅ Razorpay/Resend/Voice/WhatsApp POST → 503; WhatsApp wrong verify token → 403; bad lead token → 404; cron without secret → 401 |
| Daily re-verification | Runs at the first scheduler tick after the deploy. Nothing to test yet (no credentials) |

**Test data:**
- Removed afterwards: test agency, test Super Admin and test Agency Admin.
- Staging now holds 1 agency and 2 logins (your Super Admin + the demo client admin), 0 `.test` accounts and 0 integration rows.
- **Your Super Admin was not used or changed.**

**Screenshots:** `docs/screenshots/60-integration-center-desktop.png`, `61-integration-center-mobile.png`.

## Not tested (and why)

- **Successful live connection** for any credentialed provider: no credentials exist yet.
- **Live invalid-credential responses** from Meta, Resend, Razorpay and ElevenLabs: this sandbox's network blocks those hosts. They'll be exercised by the first real test from the staging server.
- **Webhook delivery from the providers:** needs each provider's dashboard configured with a secret.
- **Sending messages, calls or payments:** not run, by design. That needs your explicit approval.

### Meta Lead Ads (local end to end, 30 Nov 2026)
Local production build, real database, mock Graph API standing in for Meta.

| Scenario | Result |
|---|---|
| Verify handshake (right / wrong token) | ✅ Challenge echoed / 403 |
| Unsigned / wrong signature | ✅ 401 / 401 |
| Signed new lead | ✅ CRM lead (`meta_ads`) + activity with ad, campaign and form answers |
| Same lead re-delivered | ✅ Skipped (idempotent) |
| Graph API outage | ✅ 500 → Meta retries → created on retry |
| Lead for an unknown Page | ✅ Logged as unmapped |
| Live staging endpoint without secrets | ✅ POST 503, handshake 403 |

### Google Analytics 4 (30 Nov 2026)
| Check | Result |
|---|---|
| Unit tests: key parsing (raw/base64), RS256 JWT verifiable with the public key, token cache and refresh, connection test (valid / no property / revoked key / API disabled / bad key), report mapping and 30-minute cache, private-key redaction | ✅ 11/11 |
| Live Google token endpoint with a throwaway key | ✅ `invalid_grant`, so the request format is correct |
