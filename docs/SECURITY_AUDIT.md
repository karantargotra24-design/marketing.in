# Security audit: ScapeMedia Growth OS

Date: 30 Nov 2026 · Scope: the code on branch `ccr-f9efde9b-s15aac`, tested as a production standalone build locally.

**Not yet checked:** the Hostinger runtime itself and live provider accounts. They aren't deployed or connected yet.

## Summary

| Severity | Open | Fixed this phase |
|---|---|---|
| Critical | 0 | 0 |
| High | 0 | 0 |
| Medium | 2 (deployment-dependent, see M1–M2) | 2 (F1 client could read internal notes; F2 members could create/delete AI agents) |
| Low | 5 | 3 (F3 plan edits, F4 log tampering, duplicate leads) |

**No critical or high findings remain open.** The two open Medium items can only be closed by verifying them on the Hostinger staging deployment.

## Checks performed (and evidence)

| Area | Result | Evidence |
|---|---|---|
| Authentication | scrypt (N=16384) hashes, timing-safe verify, dummy hash for unknown users, generic error message, 8 failed attempts per 10 min per IP + email | `src/lib/password.ts`, `src/services/auth.ts`, e2e "rejects wrong password" |
| Sessions | 32-byte random token; only the SHA-256 is stored; HttpOnly, SameSite=Lax, Secure on https; 14-day expiry; revocable; expired sessions purged by cron | e2e: logout, password change revokes other sessions |
| Password change | Requires the current password, 12+ characters, signs out other devices, audit-logged | Phase 2 e2e step |
| Authorization | Role check in every server action and route; RLS as the second layer | `requireStaff/requireOwner`; RLS suites |
| Multi-tenant isolation | 32/32 tables with RLS; tenant-reference triggers; 5 SQL suites; pilot e2e with a rival dealership | `docs/RLS_AUDIT.md` |
| CSRF | Next.js server actions check Origin; SameSite cookies; the only cookie-authenticated GET (CSV export) has no side effects; unsubscribe links are HMAC-signed | code review |
| XSS | React escaping everywhere; no `dangerouslySetInnerHTML` or `eval`; per-request **nonce CSP with `strict-dynamic`** (no inline scripts) | grep; e2e "no CSP violations" |
| SQL injection | Tagged-template queries throughout; the 5 `tx.unsafe` sites use `$n` parameters and constant column lists only | grep review |
| SSRF | Outbound automation webhooks: https only, DNS-resolved private/loopback/link-local ranges blocked, no redirects, 8 s timeout. Provider base URLs come only from server env vars. | `src/integrations/safeFetch.ts` |
| Webhook security | HMAC on the raw body (Meta, Razorpay, Svix/Resend, ElevenLabs); timing-safe compare; replay windows; **503 when the secret isn't configured**; size limits; idempotency on event/message IDs | 4 unit tests + Phase 2 e2e |
| Rate limiting | Login, lead webhook (60/min), WhatsApp webhook, WhatsApp/email sends, AI, AI calls, ad sync, integration tests | `src/lib/rateLimit.ts` |
| Secrets | Server env only; 0 secret values found in browser bundles (scanned `.next/static` for each value); logs redact secret-like keys; `.env.local` git-ignored; webhook tokens and password hashes unreadable by API roles | scan output in the Phase 3 run |
| Dev settings in production | App refuses to start with a dev-looking `SESSION_SECRET` or a non-https `APP_URL` | unit test `env.test.ts` |
| Security headers | CSP (nonce), HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, no X-Powered-By | `curl -I` on the production build |
| HTTPS | HSTS + `upgrade-insecure-requests`; Hostinger "Force HTTPS" to be enabled at deploy | DEPLOYMENT.md |
| File uploads | CSV only, 2–3 MB caps, parsed in memory, never stored or served; formula injection neutralised on export | code + unit test |
| Error leakage | Generic API errors; Next.js hides server-action error details in production (digest only); `error.tsx` suppresses SQL-like messages | curl checks |
| Audit logging | Append-only `audit_logs` (no update/delete grants): creates, updates, exports, consent, logins, password changes, billing, integration tests | RLS audit #7 |
| Dependencies | `npm audit --omit=dev`: 0 vulnerabilities | Phase 3 run |
| Backups | `scripts/backup.sh`: custom-format dumps, integrity check, `chmod 600`, 14-day retention, run recorded in `job_runs`; restore drill matched row counts | Phase 2 + Phase 3 runs |

## Open findings

| ID | Severity | Finding | Plan |
|---|---|---|---|
| M1 | Medium | **(Still open, 30 Nov: staging app deployed; `DATABASE_URL` not yet set.)** **Outbound database connectivity from Hostinger isn't verified.** Shared and managed hosting may restrict outbound ports 5432/6543 to Supabase. If they're blocked, the app can't run there. | Gate 2 staging test: deploy only the `/api/health` check to a staging subdomain and confirm `db: up`. Needs your approval. |
| M2 | Medium | Hostinger's limits (120 s request timeout, one process, no background workers) are documented by Hostinger but not yet observed on your account. | The scheduler is now time-budgeted (≤ 90 s, resumable). Verify on staging. |
| L1 | Low | Rate limits are in memory (one Node process on Hostinger, so they work; they would weaken if scaled to several instances). | Accept for the pilot. |
| L2 | Low | The style CSP keeps `'unsafe-inline'` (only inline `style` attributes; there's no user-controlled CSS). | Accept. |
| L3 | Low | No 2FA for staff. | Next phase. Mitigated by forced password change, admin reset and sign-out-everywhere. |
| L4 | Low | `job_runs` and system `error_events` are global across agencies (no tenant data in them). | Accept while there's one agency. |
| L5 | Low | AI prompt injection: lead text is passed to the model. Output is shown as text only, and agents can't act, so the impact is limited to misleading text. | Accept; staff review AI notes. |

## Phase 5 (30 Nov 2026): live staging findings

The live Hostinger + Supabase run found 2 issues that local tests could not. Both are fixed, regression-tested and re-verified live.

| ID | Severity | Finding | Fix | Evidence |
|---|---|---|---|---|
| P5-1 | **Medium** | **Login brute-force limit bypassable.** `clientIp()` trusted the *first* `X-Forwarded-For` entry, which the client controls. Live: 10 wrong passwords with a rotating spoofed header were never limited. | The client IP now comes from the proxy-appended end (`TRUSTED_PROXY_HOPS`). A new per-email limit (20 / 15 min from any address) can't be bypassed by IP rotation. | Auth e2e now brute-forces with a rotating spoofed header and must be limited: passes locally and live (commit `61934f3`) |
| P5-2 | Medium (availability) | **Every detail page crashed on Hostinger** (client, lead, AI conversation, campaign, report, automation): `ChunkLoadError` because Hostinger's static server 404s `%5Bid%5D` paths. | Client chunk names are written without brackets; a build guard fails on any bracketed path. | Live repro fixed (commit `628b2a5`); core suite 25/25 live |
| P5-3 | Low (hardening) | 4 agency functions kept the default EXECUTE-to-PUBLIC. Not exploitable: anon has no schema usage; 2 are trigger functions; 2 check roles themselves. | Migration `20261203000002` revokes it; the catalog guard now fails on any PUBLIC/anon function grant. | Catalog guard shown **failing before** and passing after, locally and on staging |
| P5-4 | Low (design) | App writes to Supabase's `auth.users` needed broad rights. | Least-privilege DB login `growthos_app` (no superuser, no CREATEROLE). Login rows are created only via `agency.create_login_user()`, callable by that login only. | Staging grant checks; rls_roles asserts signed-in users can't call it |

**Supabase security advisor (staging, 30 Nov):**
- INFO: 3 tables with RLS and no policies (`credentials`, `sessions`, `scapeos_migrations`). This is intentional deny-all.
- WARN "Leaked password protection disabled": applies only to Supabase Auth, which this app doesn't use (it has its own scrypt login). Not applicable.

**Public exposure (staging):** 0 table grants to anon/PUBLIC, 0 function grants to anon/PUBLIC, 32/32 agency tables with RLS. The tracking table has RLS and no API grants. `DATABASE_URL` and all secrets are server-only. 0 secrets in browser bundles (Phase 3 check; build config unchanged since).

**Open after Phase 5:**
- Critical 0, High 0, Medium 0.
- M1 (Hostinger → Supabase connectivity) is **closed**: verified live.
- M2 (Hostinger limits) is **partly observed**: the app idles out after 5 min (cold start); the 120 s limit was not hit by any live run.
- Low: the existing L1–L5, plus the server-action redirect warning in logs.

## Phase 4 review (30 Nov 2026): authentication and roles

Scope: commit `7fb7943` plus fix:
- one-time Super Admin setup,
- five roles in code and RLS,
- forced password change,
- reset tokens,
- admin password reset,
- sign out everywhere,
- session fixation,
- integration on/off.

Method: the installed `security-review` skill checklist (authn/authz bypass, privilege escalation, session flaws, injection, secrets, data exposure), applied by hand. The automated sub-agent run stopped on a usage limit, so it isn't counted.

| Check | Result |
|---|---|
| Agency Admin → Super Admin escalation | Blocked. `team.ts` refuses admin→admin/owner actions; role changes are owner-only; `profiles` update RLS stays owner-only; a unique index allows one owner per agency. Tested (rls_roles + auth e2e). |
| Member/client calling admin or owner server actions directly | Blocked server-side (`requireAdmin` / `requireOwner` in every action), plus RLS. |
| Client Team Member reaching billing or approvals | Blocked in RLS (`my_admin_client_ids`) and in the review function; the page redirects. Tested. |
| Setup abuse after an owner exists / without key | Refused server-side (owner check inside an advisory-locked transaction; constant-time key check; rate-limited). Tested. |
| Cross-agency IDs (client logins, resets, disable) | Every target is checked against the actor's agency. |
| Reset tokens | 256-bit random, stored as SHA-256, 30-minute expiry, single use, link built from `APP_URL` (not the Host header), same reply for unknown emails. |
| Session fixation | Fresh token at sign-in; the pre-existing cookie's session is deleted. Tested. |
| Secrets in logs | None: passwords and tokens are never logged; the audit log stores actions, not values. |
| **Found and fixed:** CSV export allowed before the forced password change | **Low.** `/api/leads/export` read the session directly, so a login still on a temporary password could export before changing it. It now returns 403; an e2e assertion covers it. |

**Result: no Critical, High or Medium findings in Phase 4.** One Low was found and fixed. Dependency audit: 0 vulnerabilities.

## Privileged database access review (`asSystem`, RLS bypass)

- **42 call sites across 15 files**, each reviewed for explicit scoping.
- **Login and session lookups:** by token hash or email.
- **Webhooks:** by unguessable client token, provider message id, or signed event.
- **Automation engine and scheduler:** filter by `agency_id` of the event.
- **Team and client-login creation:** owner-only, checks `agency_id`.
- **Client settings:** reads the webhook token with `agency_id = <signed-in user's agency>`.
- **Monitoring inserts:** no user input in identifiers.

None of these accept a client- or agency-id from the browser without an ownership check.

## CRM modules review (1 Dec 2026, deployed `ad9c87f`)

| Area | Control | Evidence |
|---|---|---|
| Public lead forms (`/f/<token>`) | 128-bit random token; turned-off or unknown form → 404; honeypot + minimum fill time (bot-speed block) + per-IP rate limit; server-side validation; consent checkboxes recorded; form config read by the server, never through RLS | Local e2e 10/10; live: bot-speed submit blocked, real submit created one lead |
| Framing | Only `/f/` may be embedded (CSP `frame-ancestors 'self' https:`); every other page sends `X-Frame-Options: DENY` | Headers checked locally and live |
| New tables (`appointments`, `lead_forms`) | RLS on both; staff-only writes; client logins read only their own client's appointments (notes hidden in the portal); tenant-reference trigger; admin-only delete | RLS catalog guard 35/35; portal e2e |
| Tenant guard | Agency Admins can now own leads and be assigned tasks/appointments (previously rejected); still limited to the same agency | Migration 10; e2e |
| Backups | Every agency-scoped table is now included (catalog-driven) | BACKUP_AND_RECOVERY.md |

No new Critical/High/Medium findings.

## Integration completion review (30 Nov 2026, deployed `8e39250`)

New attack surfaces added in this phase, and how each is protected:

| Surface | Protection | Verified |
|---|---|---|
| Outbound webhooks | **Never sent unsigned** (32+ char secret required). `X-ScapeOS-Signature` = HMAC-SHA256 over `timestamp.body`; 5-minute replay window; webhook ID for de-duplication; SSRF guard (public HTTPS only, no redirects) | Live: valid accepted; tampered body, wrong secret, expired, unsigned and malformed all rejected; secret never echoed |
| `/api/webhooks/outbound-verify` | Built-in signature checker; stores and echoes nothing; rate-limited; 503 without a secret | Live |
| `/api/webhooks/meta-leads` | Verify-token handshake (constant-time compare); `X-Hub-Signature-256` with the app secret; fails closed (503) without it; 200 KB limit; leadgen IDs validated; idempotent per lead | Local end to end; live fails closed |
| `/api/backup` | Owner only; blocked before a forced password change; 3/hour; audited; `no-store`; workspace-scoped (cross-workspace check passed live) | Local + live |
| Connection-test results | Only pass/fail, plain-language detail (secret-redacted), and an HMAC **fingerprint** of credentials (not reversible) are stored. Changed credentials invalidate "Connected" | Live (fingerprint check), unit tests (redaction incl. private keys) |
| GA4 service-account key | Server env only; read-only scope; token cached in memory; private key redacted from any message | Unit tests; live Google token endpoint |
| Razorpay | Live keys blocked for writes unless `RAZORPAY_ALLOW_LIVE=1`; test mode never notifies customers | Code + unit tests |
| Conversations inbox | Staff only; RLS-scoped; replies go through the existing consent, opt-out and 24-hour-window checks | Local |

**Findings:**
- **Fixed during this phase:** a staging-only grant gap. The new `meta_lead_events` table would have been unwritable by the least-privilege app login, because staging has no default privileges. The migration now grants it explicitly, where that login exists.
- **No new Critical, High or Medium findings.**
