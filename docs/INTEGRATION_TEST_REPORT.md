# Integration test report

**Date:** 30 Nov 2026 · **Deployed:** `876a3c1` on staging · **Provider credentials on staging:** none (checked by name in Hostinger)

## Checklist

| Integration | Status now | Live provider test | Blocker / next step |
|---|---|---|---|
| Inbound lead webhook | ✅ Built in · working | Verified live (Phase 6); bad token → 404 re-checked today | — |
| CSV import / export | ✅ Built in · working | Verified live (Phase 6) | — |
| Outbound webhooks | ✅ Built in · working | **Verified live today:** sample delivered to a public HTTPS receiver (HTTP 200); private/localhost targets refused | Optional: set `OUTBOUND_WEBHOOK_SECRET` to sign payloads |
| Anthropic Claude | ⏳ Credentials required | Real API rejected a fake key with a clear message (local) | **Next:** `ANTHROPIC_API_KEY` |
| Razorpay | ⏳ Credentials required | Not run (no keys; sandbox can't reach the API) | Test-mode keys + webhook secret |
| Email (Resend) | ⏳ Credentials required | Not run | Domain DNS (your approval) + key |
| Meta Ads | ⏳ Credentials required | Not run | System-user token with `ads_read` |
| Google Ads | ⏳ Credentials required | Real OAuth endpoint rejected a fake client with a clear message (local) | Developer token (Basic access) + OAuth |
| WhatsApp | ⏳ Credentials required | Not run | Meta business verification + token |
| Voice (ElevenLabs) | ⏳ Credentials required | Not run | Key + number + legal review |
| Google Analytics 4 | 🗓 Planned | — | New reporting feature; not started |

**Connected: 0 of 7 credentialed integrations.** No credentials exist yet; none is shown as connected.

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
