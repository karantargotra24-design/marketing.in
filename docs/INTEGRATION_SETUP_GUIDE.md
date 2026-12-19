# Integration setup guide

**Staging:** https://engaged-slateblue-quetzal-61.hostingersite.com (written `{APP_URL}` below; the Integration Center shows the real URLs).

## How credentials are added (all providers)

1. Get the credential from the provider's own dashboard (steps below).
2. Add it in **hPanel → Websites → engaged-slateblue-quetzal-61.hostingersite.com → Node.js → Environment variables**, then **Save**. The app restarts by itself.
   - Never paste keys into chat, Git, documents or screenshots.
3. Open **Integrations** as Super Admin and press **Test connection** on that card.
   - It shows **Connected** only when a real read-only call to the provider succeeds.
   - Configured tools are also re-tested automatically once a day.
4. If a test fails, the card says why in plain words: wrong or expired key, missing permission, rate limit, provider outage or network.

**Important:**
- Add variables in hPanel; don't remove the 5 existing ones (`APP_URL`, `SESSION_SECRET`, `CRON_SECRET`, `HEALTH_TOKEN`, `DATABASE_URL`).
- I won't overwrite the environment through the API once you've added keys, because the API replaces the whole set.

**Disconnect / Reconnect:**
- **Disconnect** stops all use of a tool at once: nothing is sent, synced or called. The credentials stay on the server.
- **Reconnect** switches the tool back on and re-tests it straight away.
- To revoke a credential fully, delete it in hPanel and revoke it in the provider's dashboard.

## Recommended order

| # | Integration | Effort | Cost | Why this order |
|---|---|---|---|---|
| 1 | **Anthropic Claude** | 5 min, one key | Prepaid API credits (your purchase decision) | Unlocks the AI Center and AI lead qualification; no business verification |
| 2 | **Razorpay (test mode)** | 10 min | Free in test mode | Billing works end-to-end with no real money |
| 3 | **Email (Resend)** | 20 min + DNS | Free tier | Needs SPF/DKIM DNS records on your domain (a DNS change: your approval) |
| 4 | **Meta Ads** | 20 min | Free | Read-only ad reporting |
| 5 | **Google Ads** | Days (developer-token review) | Free | Basic access approval takes time; start early |
| 6 | **WhatsApp Cloud API** | Days (Meta business verification, templates) | Per-conversation fees | Real customer messaging |
| 7 | **Voice (ElevenLabs)** | Days + legal review | Paid plan + telephony | TRAI/DLT and consent review before any real call |

## 1. Anthropic Claude

| | |
|---|---|
| **Variables** | `ANTHROPIC_API_KEY` |
| **Where** | console.anthropic.com → Settings → API keys → Create key (e.g. "growth-os-staging") |
| **Permissions** | A standard API key. Set a monthly spend limit under Settings → Limits |
| **Billing** | The account needs prepaid credits (console.anthropic.com → Settings → Billing). Without them every AI reply fails, even with a valid key |
| **Live test** | Official SDK: `models.retrieve("claude-opus-5-5")` + `messages.countTokens` (free). Checks the key, model access and that the account can call the Messages API. No tokens billed |
| **Docs** | https://docs.claude.com/en/api/overview |

## 2. Razorpay

| | |
|---|---|
| **Variables** | `RAZORPAY_KEY_ID` (`rzp_test_…`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| **Where** | dashboard.razorpay.com → **Test mode** → Account & Settings → API keys → Generate |
| **Webhook** | Account & Settings → Webhooks → Add: URL `{APP_URL}/api/webhooks/razorpay`. Secret: a long random string (also goes in `RAZORPAY_WEBHOOK_SECRET`). Events: `subscription.*`, `payment_link.*`, `payment.failed` |
| **Live test** | `GET /v1/payments?count=1`: read-only, nothing charged; shows test or LIVE mode |
| **Rule** | Live keys only after KYC and your written sign-off. Even then, live keys can't create plans, subscriptions or links until `RAZORPAY_ALLOW_LIVE=1` is set. Test mode never asks Razorpay to SMS or email customers |
| **Docs** | https://razorpay.com/docs/api |

## 3. Email (Resend)

| | |
|---|---|
| **Variables** | `RESEND_API_KEY`, `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET` |
| **Domain** | resend.com → Domains → Add (recommended: `mail.scapemedia.in`). Add the SPF/DKIM records it lists to your DNS (Hostinger DNS for scapemedia.in). **DNS change: I won't do it without your approval** |
| **Key** | API keys → Create with **Sending access**, limited to that domain |
| **From** | `EMAIL_FROM="ScapeMedia <hello@mail.scapemedia.in>"` |
| **Webhook** | Webhooks → Add endpoint `{APP_URL}/api/webhooks/resend`; events `email.delivered`, `email.bounced`, `email.complained`; signing secret → `RESEND_WEBHOOK_SECRET` |
| **Live test** | `GET /domains`. A sending-only key is accepted (Resend answers `restricted_api_key`). A full-access key also checks that the `EMAIL_FROM` domain is **Verified** |
| **Docs** | https://resend.com/docs |

## 4. Meta Ads (Marketing API v26.0)

| | |
|---|---|
| **Variables** | `META_ACCESS_TOKEN` |
| **Where** | business.facebook.com → Settings → Users → System users → Add (Admin) → Assign assets: each client ad account with *View performance*. Then Generate token for your app with `ads_read` and expiry **Never** |
| **Client accounts** | Client-owned ad accounts must first be shared with your Business (partner access) |
| **Live test** | `GET /me` + `GET /me/adaccounts`. It fails if the token reads **no** ad accounts |
| **After connecting** | Enter each client's `act_…` ID in Clients → client → Settings |
| **Docs** | https://developers.facebook.com/docs/marketing-api |

## 5. Google Ads (API v26)

| | |
|---|---|
| **Variables** | `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_LOGIN_CUSTOMER_ID` |
| **Developer token** | Manager (MCC) → Admin → API Center. Apply for **Basic access**: test-only tokens can't read real accounts |
| **OAuth client** | Google Cloud console → enable Google Ads API → OAuth consent screen (**publish to Production**, or refresh tokens expire after 7 days) → Credentials → OAuth client |
| **Refresh token** | Authorise once with scope `https://www.googleapis.com/auth/adwords`, as a Google user with access to the MCC |
| **Live test** | Refreshes the token, then calls `customers:listAccessibleCustomers` with the developer token. Explains `invalid_grant`, `DEVELOPER_TOKEN_NOT_APPROVED` and `USER_PERMISSION_DENIED` |
| **Docs** | https://developers.google.com/google-ads/api/docs/start |

## 6. WhatsApp Business (Cloud API)

| | |
|---|---|
| **Variables** | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `META_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_INBOUND_CLIENT_ID` |
| **Prerequisites** | Meta business verification, plus a number that isn't used in the WhatsApp app |
| **Token** | System user with `whatsapp_business_messaging` + `whatsapp_business_management`, expiry Never |
| **Webhook** | WhatsApp → Configuration. Callback `{APP_URL}/api/webhooks/whatsapp`; verify token = `WHATSAPP_VERIFY_TOKEN`; subscribe to **messages** |
| **Live test** | `GET /{phone-number-id}`: shows the number, verified name and quality rating. Warns if the webhook secrets are missing |
| **Rule** | No real message is sent during testing |
| **Docs** | https://developers.facebook.com/docs/whatsapp/cloud-api |

## 7. Voice AI (ElevenLabs Agents)

| | |
|---|---|
| **Variables** | `ELEVENLABS_API_KEY`, `ELEVENLABS_PHONE_NUMBER_ID`, `ELEVENLABS_WEBHOOK_SECRET`, `VOICE_CALL_HOURS` |
| **Where** | elevenlabs.io → Agents (create agent) → Phone numbers (import Twilio/SIP, assign agent, copy ID) → API keys (ElevenAgents access) |
| **Webhook** | Post-call webhook `{APP_URL}/api/webhooks/voice` with an HMAC secret → `ELEVENLABS_WEBHOOK_SECRET` |
| **Live test** | `GET /v1/convai/phone-numbers/{id}`: **no call is placed** |
| **Rule** | Legal review of TRAI/DLT and consent before any real call |
| **Docs** | https://elevenlabs.io/docs/agents-platform/overview |

## 8. Meta Lead Ads (instant forms)

| | |
|---|---|
| **Variables** | `META_ACCESS_TOKEN` (same system user as Meta Ads), `META_APP_SECRET`, `META_LEADS_VERIFY_TOKEN` |
| **Permissions** | `leads_retrieval`, `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement` (+ `ads_read` for reporting). Assign each client Page to the system user with the **Leads** task |
| **Webhook** | Meta app → Webhooks → **Page** → subscribe to `leadgen`. Callback `{APP_URL}/api/webhooks/meta-leads`; verify token = `META_LEADS_VERIFY_TOKEN` |
| **Per client** | Clients → client → Settings → **Facebook Page ID** → **Subscribe Page to lead webhook** |
| **Live test** | `GET /me/permissions`: must include `leads_retrieval`. No lead or ad is changed |
| **Behaviour** | Signed webhook → lead fetched → de-duplicated (by phone/email and by leadgen ID) → scored, assigned, automations run. A temporary Graph error makes Meta retry. Unknown Pages are logged as unmapped |
| **Docs** | https://developers.facebook.com/docs/marketing-api/guides/lead-ads |

## 9. Google Analytics 4 (website traffic in reports)

| | |
|---|---|
| **Variables** | `GOOGLE_SERVICE_ACCOUNT_JSON` (the whole JSON key, or its base64) |
| **Where** | Google Cloud console → enable **Google Analytics Data API** and **Google Analytics Admin API** → IAM → Service accounts → create → Keys → Add key → JSON |
| **Access** | In each client's GA4: Admin → Property access management → add the service-account email as **Viewer** |
| **Per client** | Clients → client → Settings → **GA4 property ID** (digits) |
| **Live test** | Signs a JWT (RS256, `analytics.readonly`) → token → Admin API `accountSummaries`: lists readable properties. Nothing is changed |
| **Behaviour** | Reports and the client portal show sessions, users, new users, engagement rate and top channels for the selected period (cached 30 minutes) |
| **Docs** | https://developers.google.com/analytics/devguides/reporting/data/v1 |

## Built-in integrations

- **Inbound lead webhook:** copy the URL from Clients → client → Settings.
- **CSV:** Leads → Import / Export; Marketing → Import report CSV.

### Outbound webhooks (signing secret required)

Webhooks are **never sent unsigned**. Without `OUTBOUND_WEBHOOK_SECRET` (32+ characters):
- the automation "Send webhook" step fails with a clear reason;
- **Send test webhook** is refused.

1. Generate a random secret of at least 32 characters (e.g. your password manager's generator). Keep a copy there: your receivers need it.
2. hPanel → Node.js → Environment variables → add `OUTBOUND_WEBHOOK_SECRET` → Save.
3. Integrations → Outbound webhooks → **Send test webhook** with the URL left empty. The built-in receiver (`{APP_URL}/api/webhooks/outbound-verify`) checks the signature exactly as your receiver should. The card turns **Connected** only if it matches.

Every request carries these headers:

| Header | Value |
|---|---|
| `X-ScapeOS-Timestamp` | Unix seconds |
| `X-ScapeOS-Signature` | `v1=` + hex HMAC-SHA256(secret, `"<timestamp>.<raw body>"`) |
| `X-ScapeOS-Webhook-Id` | Unique ID, for de-duplication |

**Receiver check (Node.js).** Verify against the **raw** body and reject anything older than 5 minutes:

```js
const crypto = require("crypto");
function verify(secret, rawBody, ts, sig) {
  if (!ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const expected = "v1=" + crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
```

Zapier/Make catch hooks can't verify signatures themselves. Use them only for non-sensitive data, or put a verifying step (your server or Apps Script) in front.

## Planned

**Google Analytics 4:** not built yet. It needs a reporting feature (traffic in client reports), not just a connection.
