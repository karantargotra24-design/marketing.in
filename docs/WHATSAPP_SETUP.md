# WhatsApp Cloud API: setup and operations

Cost: ₹0. Meta's test number, test messages to up to 5 verified numbers and the webhook are free. No SIM, BSP or paid API.

## 1. Meta (you do this; it needs your Facebook login and OTP)
1. developers.facebook.com → My Apps → **Create app** → use case "Other" → type **Business** → name e.g. "ScapeMedia OS".
2. In the app: **Add product → WhatsApp → Set up**. Pick or create a Meta Business portfolio. Meta creates a **test number** and the approved `hello_world` template.
3. WhatsApp → **API Setup**:
   - Copy **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`.
   - Copy **WhatsApp Business Account ID** → enter it in OS → Integrations → WhatsApp (or `WHATSAPP_BUSINESS_ACCOUNT_ID`).
   - **To** → "Manage phone number list" → add your own WhatsApp number → enter the code Meta sends.
   - **Temporary access token** → `WHATSAPP_TOKEN` (expires in 24h; fine for the first test). Lasting token: Business settings → Users → System users → Add (Admin) → Assign assets (the app + the WhatsApp account, full control) → Generate token, expiry "Never", permissions `whatsapp_business_messaging` + `whatsapp_business_management`.
4. App settings → **Basic** → App secret → Show → `META_APP_SECRET`.
5. Choose a long random string → `WHATSAPP_VERIFY_TOKEN`.
6. Pick the client that receives new WhatsApp contacts (Clients → open → ID in the URL) → `WHATSAPP_INBOUND_CLIENT_ID`.

## 2. Server (hPanel → Websites → site → Node.js → Environment variables)
Add the 5–6 variables above, save, wait for the restart. **Do not add `WHATSAPP_ALLOW_PRODUCTION`** until production is approved in writing.

## 3. Webhook (Meta)
WhatsApp → **Configuration** → Webhook → Edit: callback `https://<site>/api/webhooks/whatsapp`, verify token = `WHATSAPP_VERIFY_TOKEN` → Verify and save → **Manage** → subscribe to `messages`.

## 4. Test inside the OS (Integrations → WhatsApp)
1. **Test connection** → "Number … (Test Number)".
2. Add your number as a test recipient → Save.
3. **Send test message** (hello_world) → arrives on your phone; status moves sent → delivered → read.
4. Reply from your phone → a lead appears in the inbound client, the conversation shows in **Conversations** with an unread count and a "Reply on WhatsApp" task.
5. Within 24h, reply from the thread, or use **Draft a reply with AI** (needs `FREE_AI_API_KEY`) and approve it.
6. Send `STOP` from your phone → the contact is opted out and the composer locks.

## Safety model
- **Test mode (default):** only allow-listed test recipients can receive messages; automations never send.
- **Production:** needs `WHATSAPP_ALLOW_PRODUCTION=1` on the server, a passing connection test, and the Super Admin typing `ENABLE PRODUCTION`. Even then: plan feature, STOP opt-out, opt-in for templates and the 24-hour window are enforced on every send.
- Webhooks: signature (HMAC-SHA256 with the app secret) checked on the raw body before parsing; 600/min rate limit; 1 MB cap; payload-level and message-level de-duplication; bad signatures logged without payload; event log kept 30 days, counts only.
- AI never sends: drafts are stored as suggestions; a person edits and presses **Approve & send**. Drafts starting with `ESCALATE:` are flagged for a human.

## Rollback
- Turn off: Integrations → WhatsApp card → Disconnect (all sends skipped), or remove the env vars.
- Code: redeploy the previous commit. The migration is additive; old code ignores the new tables. Rolling the schema back is not needed.
