# SCAPEMEDIA OS: Go-live checklist (everything needed to make it fully functional)

**Live app:** https://os.scapemedia.in · **Updated:** 2 Dec 2026
**Where keys go:** hPanel → Websites → **os.scapemedia.in** → Node.js → Environment variables → add → **Save and redeploy**. Never paste keys in chat.
**Who:** 🧑 = you, 🤝 = outsource (CA / developer / Meta partner), 🤖 = me (Claude) after you reply "done".
**Prices:** approximate; check each provider's current pricing before paying.

---

## A. Business basics (do first)

| ✔ | Item | Who | Cost | Why |
|---|---|---|---|---|
| ☐ | **Renew Hostinger before 13 Dec** (plan is set to non-renewing) | 🧑 | ₹799/mo | Live site stops when it expires |
| ☐ | **Supabase Pro** for `growth-os-production` | 🧑 | ~$25/mo (~₹2,100) | Daily automatic backups. Until then: Settings → System → Download backup weekly |
| ☐ | **Business documents ready:** GST certificate, business PAN, address proof, bank details, company website (scapemedia.in), business email | 🧑 / 🤝 CA | — | Needed for Meta, Razorpay and Google verification |
| ☐ | **Privacy Policy, Terms, Refund Policy** pages on scapemedia.in | 🤝 | — | Meta app review and Razorpay KYC require them |
| ☐ | **Consent wording** for forms and WhatsApp (DPDP Act 2023, TRAI/DND for calls) | 🤝 legal | — | Lawful messaging and calling |

## B. Integrations (one at a time, in this order)

### 1. Anthropic (AI replies, AI lead scoring)
- ☐ 🧑 console.anthropic.com → Billing → **add credits** (start with $10–20).
- ☐ 🧑 Add `ANTHROPIC_API_KEY` to **os.scapemedia.in**. Production doesn't have it yet; it's only on staging.
- ☐ 🤖 Live test, then one approved paid test reply.

### 2. Razorpay (subscriptions, invoices, payment links)
- ☐ 🧑 Dashboard **Test Mode** → API Keys → **Regenerate** (the old test key was exposed as a variable name).
- ☐ 🧑 Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` (any random text of 32+ characters).
- ☐ 🧑 Razorpay → Webhooks → URL `https://os.scapemedia.in/api/webhooks/razorpay`, same secret. Events: subscription.*, payment_link.*, payment.failed.
- ☐ 🤖 Read-only test + test-mode payment cycle. **No real money.**
- ☐ 🧑 Later: complete **KYC** → live keys. Going live needs your approval and `RAZORPAY_ALLOW_LIVE=1`. Fee is about 2% per payment.

### 3. Email: Resend (notifications, lead emails)
- ☐ 🧑 resend.com account → add domain **scapemedia.in** → copy the DNS records it shows.
- ☐ 🧑 Approve the DNS change. I can add the records in Hostinger DNS; **crm.scapemedia.in is untouched**.
- ☐ 🧑 Add `RESEND_API_KEY`, `EMAIL_FROM` (e.g. `ScapeMedia <crm@scapemedia.in>`) and `RESEND_WEBHOOK_SECRET`. Webhook URL: `https://os.scapemedia.in/api/webhooks/resend`.
- Cost: free tier (3,000 emails a month), then ~$20/mo.
- Also enables **"Forgot password"** emails.

### 4. Meta: one app + one System User (covers Ads, Lead Ads, WhatsApp)
- ☐ 🧑 developers.facebook.com → Create app (Business) → App Secret → `META_APP_SECRET`.
- ☐ 🧑/🤝 business.facebook.com → **Business verification** (uses the documents in section A; takes days).
- ☐ 🧑 System user (Admin) → assign client **ad accounts** and **Pages** → generate a token that **Never** expires → `META_ACCESS_TOKEN`. Permissions:
  - `ads_read`
  - `leads_retrieval`
  - `pages_show_list`
  - `pages_manage_metadata`
  - `pages_read_engagement`
- ☐ 🧑 Clients share their ad accounts and Pages with your Business (partner access).

**4a. Meta Ads reporting**
- ☐ 🤖 Test. Then in the app: Clients → client → Settings → `act_…` ID.

**4b. Facebook + Instagram Lead Ads**
- ☐ 🧑 Add `META_LEADS_VERIFY_TOKEN` (random text).
- ☐ 🧑 Meta app → Webhooks → Page → `leadgen`, URL `https://os.scapemedia.in/api/webhooks/meta-leads`.
- ☐ 🧑 Per client: Page ID → **Subscribe Page**.

### 5. WhatsApp Business Cloud API
- ☐ 🧑 **Now:** Meta's free **test number** (WhatsApp → API Setup) → add `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`, then verify your own phone as a recipient.
- ☐ 🧑 **Real number:** a new SIM or number that isn't on the WhatsApp app, plus business verification and a display name approved by Meta.
- ☐ 🧑 Add `WHATSAPP_VERIFY_TOKEN` (random text) and `WHATSAPP_INBOUND_CLIENT_ID` (the client that receives inbound chats).
- ☐ 🧑 Webhook: `https://os.scapemedia.in/api/webhooks/whatsapp`, subscribed to **messages**.
- ☐ 🧑 Get **message templates** approved (welcome, follow-up, test-drive reminder).
- Cost: replies within 24 hours are free; templates cost about ₹0.12–0.90 each.

### 6. Google Ads (campaign data)
- ☐ 🧑 **MCC (manager) account**: link client accounts.
- ☐ 🧑/🤝 Apply for a **Developer token** with **Basic access** (Google review takes days) → `GOOGLE_ADS_DEVELOPER_TOKEN`.
- ☐ 🧑/🤝 Google Cloud project → OAuth client → `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN` and `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (MCC ID without dashes).
- ☐ 🤖 Test. Per client: the 10-digit customer ID in Settings.
- Cost: free.

### 7. Google Analytics 4 (website traffic in reports)
- ☐ 🧑 Google Cloud → Service account → JSON key → `GOOGLE_SERVICE_ACCOUNT_JSON` (paste the whole JSON).
- ☐ 🧑 In each client's GA4: Admin → Property access → add the service-account email as **Viewer**.
- ☐ 🧑 Per client: GA4 **property ID** in Settings.
- Cost: free.

### 8. AI voice calls: ElevenLabs (optional)
- ☐ 🧑 ElevenLabs plan + a phone number (Twilio/SIP) + an agent → `ELEVENLABS_API_KEY`, `ELEVENLABS_PHONE_NUMBER_ID`, `ELEVENLABS_WEBHOOK_SECRET`.
- ☐ 🤝 Legal check: consent, DND and calling hours. Only consenting leads are called, 10:00–19:00.
- Cost: from ~$22/mo + call minutes.

### 9. Outbound webhooks
- ✅ Done on production (signing secret set).

## C. Inside the app (you, about 30 minutes)

- ☐ **Billing:** Add suggested plans → set real prices, modules and limits.
- ☐ **Settings:** agency brand name and report footer.
- ☐ **Settings → Team:** add Agency Admin and team logins.
- ☐ **Per client:**
  - Add client (pipeline type) → **Plan & access** (plan or trial).
  - Settings → ad account / Page / GA4 / Google Ads IDs.
  - Custom fields; client portal login.
- ☐ **Lead forms:** create a form per campaign → embed on the client's site or use as a landing page.
- ☐ **Automations:** enable the speed-to-lead and hot-lead templates.
- ☐ **Weekly:** Settings → System → **Download backup** (until Supabase Pro).

## D. Per-client onboarding info (collect from each client)

- ☐ Business name, logo, city, contact person, phone, email, website
- ☐ Meta ad account ID (`act_…`) + Facebook Page ID: partner access to your Business
- ☐ Google Ads customer ID: linked to your MCC
- ☐ GA4 property ID: Viewer access for the service account
- ☐ WhatsApp: which number/brand. Today the app supports **one agency number**; per-client numbers are in section E
- ☐ Chosen plan, trial or paid, and who gets portal logins (Admin / Team)
- ☐ Lead fields they need (car model, budget, finance, exchange…)

## E. Not built yet (outsource or ask me)

| Feature | Why you'd want it | Size |
|---|---|---|
| **Per-client WhatsApp numbers** | Each dealership chats from its own number | Medium |
| **In-app key entry** (Integration Center form, encrypted) | No more hPanel environment variables | Medium |
| **Instagram/Facebook auto-publishing** + Instagram DMs | Content calendar posts by itself | Large (Meta app review) |
| **File storage** (documents, creatives per client) | Attach files to leads and clients | Medium |
| **Separate Contacts / Companies / Deals** | Classic CRM objects (today leads and clients cover these) | Medium |
| **AI usage limits per client** | Charge for AI by plan | Small |
| **Razorpay mid-cycle upgrade proration** | Automatic price difference on plan change | Small |

## F. Already done ✅

- Production on **os.scapemedia.in**: HTTPS, database (Mumbai), scheduler, health checks green; your Super Admin account was created.
- CRM, pipeline, conversations, calendar, lead forms, automations, reports and client portal.
- Plans and feature control per client, enforced on the server.
- Security: client data isolation, audit log, backups and restore tested.
- Staging kept for testing: https://engaged-slateblue-quetzal-61.hostingersite.com
