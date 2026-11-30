# Authentication, roles and sessions

Status: implemented and tested locally (browser suite `tests/e2e/auth.e2e.cjs`, 22/22). Deployed to Hostinger staging. Live sign-in still waits for `DATABASE_URL` on staging.

## The five roles

| Product role | Stored as | Can do | Cannot do |
|---|---|---|---|
| **Super Admin** | `profiles.role = 'owner'` (one per agency, enforced by a unique index) | Everything: team, agency settings, billing plans, integrations (test, switch on/off), AI agent setup, System monitoring, audit log | — |
| **Agency Admin** | `profiles.role = 'admin'` | All client work; adds/disables/resets **Team Members and client logins**; agency settings; deletes clients; reads audit log | Create or manage other Admins or the Super Admin; billing plans; integrations; AI agent setup; System tab |
| **Agency Team Member** | `profiles.role = 'member'` | All client work: clients, leads, tasks, campaigns, content, automations, reports | Team management, agency settings, client deletion, audit log |
| **Client Admin** | `profiles.role = 'client'` + `client_users.client_role = 'admin'` | Own client portal: KPIs, report, content approvals, invoices and subscription | Anything of other clients; any staff page |
| **Client Team Member** | `profiles.role = 'client'` + `client_users.client_role = 'member'` | Own client portal, read-only | Approve/reject content, see billing |

**Where it is enforced:**
- **Server code:** `requireUser`, `requireStaff`, `requireAdmin` and `requireOwner` in `src/services/auth.ts`, plus the rules in `src/services/team.ts`.
- **PostgreSQL RLS:** migration `20261202000001_roles_auth.sql` adds `agency.is_admin()` and `agency.my_admin_client_ids()`.

Hiding a button is never the only control. Existing client logins became Client Admins, so they keep the access they had.

## First Super Admin (one-time setup)

- **No public sign-up and no default password.** The first owner is created at `/setup`, which works only while both conditions hold:
  1. the server has `SETUP_TOKEN` (24+ characters) set as an environment variable, and
  2. no Super Admin exists yet.
- **What happens:**
  - The setup key is compared in constant time.
  - Attempts are rate-limited to 5 per 15 minutes per IP.
  - Creation runs under a database advisory lock, so two parallel submissions cannot both pass.
  - The password is hashed with scrypt, and the user is signed in.
- **Lock:** once an owner exists, `/setup` shows "Setup complete" with no form, and the server refuses any further attempt, whatever key is sent. A second owner is also blocked by a unique index in the database.
- **After setup:** remove `SETUP_TOKEN` from hPanel. It's harmless once locked, but there's no reason to keep it.

**Staging, step by step:**
1. Add `DATABASE_URL` in hPanel (see DEPLOYMENT.md).
2. Open `https://engaged-slateblue-quetzal-61.hostingersite.com/setup`.
3. Paste the setup key from the private staging env file. It was never committed or shown in chat.
4. Choose your own email and password (12+ characters).

## Passwords

- **Hashing:** scrypt (N=16384, r=8, p=1, 16-byte salt). Comparisons are constant-time, and a dummy hash is checked for unknown emails, so timing doesn't reveal which emails exist.
- **Temporary passwords:** every login created or reset by an admin gets a temporary password (12+ characters) and **must set its own at first sign-in**. The redirect is enforced server-side: every page and action goes through `requireUser`, and the CSV export checks it too.
- **Change password:** Settings → My account. Requires the current password. Other devices are signed out.
- **Admin reset:** Settings → Team → Reset password sets a temporary password, deletes all of that user's sessions and forces a change.
- **Forgot password:**
  - Works only when Resend is configured.
  - It sends a single-use link that expires after 30 minutes. Only the token's SHA-256 is stored, and all sessions end after a reset.
  - The reply is the same whether or not the email exists.
  - Without Resend, the page honestly tells users to ask their admin.

## Sessions

- **Token:** a random 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS). The database stores only its SHA-256.
- **Lifetime:** 14 days. Expired sessions are rejected and cleaned up at the next sign-in.
- **Fixation:** a fresh token is issued at every sign-in, and any session id the browser sent beforehand is deleted.
- **Sign-out controls:** sign out (this device), sign out other devices, and **sign out everywhere**.
- **Revocation:** disabling a login, resetting its password or changing its role ends its sessions immediately.
- **Brute force:** 8 failed sign-ins per IP+email per 10 minutes. Rate limits are in memory, which fits Hostinger's single Node process.

## Route protection

- **Proxy:** `src/proxy.ts` sends any request without a session cookie to `/login`, or returns 401 for private APIs.
- **Server check:** every page then validates the session on the server, so a forged cookie also ends at `/login` (tested).
- **Public routes:** `/login`, `/setup`, `/forgot-password`, `/reset-password`, signed webhooks, `/api/cron` (bearer secret), `/api/health` (details only with `HEALTH_TOKEN`) and `/api/unsubscribe` (HMAC link).
- **Verified live on staging (30 Nov):** all 19 private routes redirect to sign-in, and the export API returns 401.
