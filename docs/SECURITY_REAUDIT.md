# Security re-audit (Phase 6)

**Date:** 30 Nov 2026 · **Deployed:** `a601534` · **Target:** Hostinger staging + Supabase `growth-os-staging`

**Live test identity:** an **isolated temporary test workspace** with its own test Super Admin. You approved it; it was deleted afterwards. The real ScapeMedia workspace and `admin@scapemedia.in` were never used, and their password was never touched.

**Labels:**
- **LIVE:** verified on the deployed site.
- **LOCAL:** verified against the production build locally.
- **CODE:** inferred from source review.

## Result

- **Critical 0 · High 0 · Medium 0 open.**
- **New this phase:** 1 Low (soft-404 status).
- **Fixed in earlier phases:** P5-1 (spoofable IP / brute-force bypass) and P5-2 (detail-page 404), both still verified fixed live.

## Checks

| Area | Result | Evidence |
|---|---|---|
| Authentication | Same error for unknown email, wrong password and wrong portal; no session issued on failure | LIVE (auth suite) |
| Portal separation | ADMIN/CLIENT logins only accept their own roles; a session moved to the other portal is rejected | LIVE (suite + session switched in the DB → `/login`) |
| Authorization (direct requests) | A **client session replaying the real "add team login" server action** was rejected server-side (redirect, "Only an agency admin can do that"); **0 logins created** (DB check) | LIVE |
| CSRF | Same action with `Origin: https://evil.example` was **rejected (500)** by Next.js's server-action origin check; 0 logins created. Cookies are `SameSite=Lax`. | LIVE |
| Five roles | SA/AA/TM/CA/CM permissions, client staff-page blocks, AA limits | LIVE (auth suite) + `rls_roles` on staging |
| Workspace isolation | The test workspace's team list showed **only its own people** (never `admin@scapemedia.in`); the RLS isolation suites pass on staging | LIVE + staging SQL |
| Session management | HttpOnly, SameSite=Lax, Secure; fresh id at sign-in (fixation test); 14-day expiry; expired session rejected; sign out everywhere; revocation on disable/reset/role change | LIVE |
| Password hashing | scrypt N=16384 r=8 p=1, 16-byte salt; constant-time compare; dummy hash for unknown emails | CODE + DB (`scrypt$16384$8$1…` prefix) |
| Password change enforcement | Temporary-password users can't open any page or export until they change it | LIVE |
| Password reset | Email reset is off until Resend is configured (honest message); a bad reset token is rejected; tokens are 256-bit, stored hashed, 30 min, single use | LIVE (no email) + LOCAL/CODE |
| Brute force / rate limits | Per IP+email (8/10 min) and per email (20/15 min); a rotating spoofed `X-Forwarded-For` is still limited | LIVE |
| Proxy/IP handling | Client IP from the proxy-appended `X-Forwarded-For` entry, never the client-supplied first one | LIVE (P5-1 regression) |
| SQL injection | All queries use `postgres.js` tagged templates (parameterised); the only `unsafe()` calls take constant strings (`set local role authenticated`) | CODE |
| XSS | React escaping; no `dangerouslySetInnerHTML` on user data; CSP with a per-request nonce and `strict-dynamic` | CODE + LIVE (CSP header) |
| API access control | `/api/leads/export`: 401 signed out, 403 for clients and before a forced password change; `/api/cron` 401 without the secret; `/api/health` details only with a token | LIVE |
| RLS | 32/32 tables, 6/6 suites on staging; catalog guard: no anon/PUBLIC table or function grants | Staging SQL |
| Database privileges | App uses `growthos_app`: no superuser, no CREATEROLE, no direct `auth.users` writes (narrow `create_login_user()`) | Staging SQL |
| File uploads | CSV only, 2–3 MB limits, parsed in memory, **never stored or served**; export is formula-safe | CODE + LIVE (import) |
| Webhooks | Without secrets all provider webhooks **fail closed** (503); WhatsApp verify 403; bad lead token 404; signature checks on the raw body | LIVE (fail-closed) + LOCAL (signed flows, Phase 2 suite) |
| Secret management | Secrets only in Hostinger env vars (5 keys, names only listed); none in Git; 0 secret names in client bundles | Hostinger API + build scan |
| Security headers | HSTS, CSP, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy | LIVE |
| Error disclosure | Bad/unknown record URLs show a generic "Not found" page with **no stack traces, SQL or file paths**; the health endpoint redacts DB error details | LIVE |
| Audit logging | Logins created/disabled/reset, role changes, password changes, setup, integration tests/switches and exports are logged; append-only | LIVE (AA can read; TM/clients can't) |
| One-time setup | Locked ("Setup complete"); `SETUP_TOKEN` removed from Hostinger; a second owner is blocked by a unique index | LIVE |

## Findings

| ID | Severity | Status | Finding |
|---|---|---|---|
| P6-1 | Low | Open (cosmetic) | Unknown or invalid record URLs (e.g. `/leads/not-a-uuid`) render the Not-found page with **HTTP 200** instead of 404 (streamed page). No data exposure; affects monitoring/SEO semantics only. |
| L1 | Low | Accepted | Rate limits are in memory. The app also restarts after 5 idle minutes (Hostinger `lsnode`), which resets counters. An active attack keeps the process alive, so counters persist during an attack. A shared store is needed if it ever scales beyond one process. |
| L2 | Low | Accepted | CSP allows inline `style` attributes (no user-controlled CSS). |
| L3 | Low | Open | No 2FA for staff (mitigated by forced password change, rate limits and sign-out-everywhere). |
| L4 | Low | Accepted | Global `job_runs`/system `error_events` (no tenant data). |
| L5 | Low | Accepted | AI prompt injection: output is text only; agents can't act. |
| P6-2 | Info | n/a | Supabase advisor "Leaked password protection disabled" concerns Supabase Auth, which this app doesn't use. |

**Not tested live:**
- Real provider webhooks with real secrets: no credentials exist (signed flows pass locally).
- Email password reset delivery: Resend isn't configured.
