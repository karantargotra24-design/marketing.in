# Phase 5: final acceptance report

Date: 30 Nov 2026 · Branch `ccr-f9efde9b-s15aac` · Staging: https://engaged-slateblue-quetzal-61.hostingersite.com

## 1. Executive summary

**Status: PARTIALLY COMPLETE.**

**Done and verified:**
- The staging app on Hostinger is **connected to Supabase**, through a new least-privilege database login.
- Authentication, all five roles, RLS and route protection are verified **on the live site**.
- The live run found **two real defects that local tests could not**:
  - a login brute-force bypass by spoofing `X-Forwarded-For`;
  - every detail page crashing on Hostinger.

  Both are fixed, regression-tested and re-verified live.
- The auth and core browser suites pass live.

**Not complete:**
- The Phase 2 and dealership-pilot suites **did not run live**: their test runner must query Postgres directly, and this sandbox only allows HTTPS out. They pass locally on the same commit.
- Your own Super Admin and the pre-expiry backups are user actions.

## 2. Verified architecture (from source and live system)

| Layer | Verified fact |
|---|---|
| App | Next.js 16.4.6 App Router; server actions + route handlers. **No Express server** (the prompt's "Express" assumption doesn't match the code). |
| Runtime | Hostinger Node.js website, **Node 22**, LiteSpeed `lsnode` runner, Next.js standalone output; build script `build:webpack` (stored as default) |
| Database | PostgreSQL 17 on Supabase `growth-os-staging` (ap-south-1), via the **Supavisor transaction pooler** (`aws-0-ap-south-1…:6543`, `sslmode=require`), `postgres.js` with `prepare:false`, 10 s connect timeout |
| Auth | App-owned (not Supabase Auth): scrypt passwords, SHA-256-hashed session tokens, `HttpOnly` cookie |
| Authorization | Server checks (`requireUser/Staff/Admin/Owner`) **plus** RLS: every signed-in query runs as role `authenticated` with JWT claims |
| Scheduler | Hostinger cron `*/15 * * * *` → `POST /api/cron` (bearer secret) |

## 3. Database connection evidence

| Check | Expected | Actual | Result | Evidence |
|---|---|---|---|---|
| `DATABASE_URL` on Hostinger | Present, never printed | Present (6 variables: APP_URL, CRON_SECRET, DATABASE_URL, HEALTH_TOKEN, SESSION_SECRET, SETUP_TOKEN) | ✅ | Hostinger env API (names only) |
| Live query through the pooler | `db: up` | `{"ok":true,"db":"up","latencyMs":6,"migrations":{"n":6,…}}`, then 7 after migration 7 | ✅ | `/api/health` with `HEALTH_TOKEN` |
| Hostinger → Supabase egress (old M1) | Reachable | Reachable (the first attempt on the wrong cluster `aws-1` reached the pooler and got "tenant not found"; `aws-0` connects) | ✅ **M1 closed** | Health error class, then success |
| Least privilege | No superuser, no CREATEROLE, no direct `auth.users` writes | `growthos_app`: LOGIN, BYPASSRLS, member of `authenticated`; INSERT on `auth.users` = **false**; login rows only via `agency.create_login_user()` | ✅ | Staging role and grant query |
| Password handling | Never shown | Generated in the sandbox; only a SCRAM-SHA-256 verifier went to Supabase; URL set through the API without printing | ✅ | — |
| Migrations | All applied | **7/7** (`scapeos_migrations`) | ✅ | Staging query |
| Tables / RLS | 32 / 32 | 32 / 32 | ✅ | `rls_catalog` on staging |
| Scheduler | Runs, protected | Without secret → **401**; with secret → 200; cron job created | ✅ | curl + Hostinger cron API |

## 4. Authentication and role validation (live, staging)

**Live auth suite** (`tests/e2e/auth.e2e.cjs`, run `0klhq`): **20 passed, 2 skipped, 0 failed**. The 2 skipped steps were verified live separately (rows 6 and 14 below).

| # | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| 1 | 19 private routes + export API, signed out | Redirect to /login; API 401; forged cookie rejected | As expected | ✅ | `docs/e2e-auth-live-results.json` |
| 2 | Sign-in page | Branded; setup link only while no owner; forgot-password | As expected | ✅ | screenshot 40 |
| 3 | Setup with wrong key | Rejected | "Setup key is not valid" | ✅ | live results |
| 4 | First Super Admin via setup key | Created, lands on dashboard | As expected | ✅ | screenshots 41, 42 |
| 5 | Setup after owner exists | Locked (page and server) | "Setup complete", no form | ✅ | live results |
| 6 | Second owner directly in the DB | Unique violation | `LIVE_SECOND_OWNER_BLOCKED` (rolled back) | ✅ | Supabase connector, run `zra6t` |
| 7 | Brute force with **rotating spoofed X-Forwarded-For** | Rate-limited | Limited (failed before the fix; passes after) | ✅ | live results |
| 8 | Session cookie | HttpOnly, SameSite=Lax, Secure, new id at sign-in | As expected | ✅ | live results |
| 9 | Agency Admin added; first sign-in | Forced password change; export 403 before change | As expected | ✅ | screenshot 43 |
| 10 | Agency Admin limits | Team + audit log; no System tab, no admins, no AI setup, no integration tests | As expected | ✅ | live results |
| 11 | Agency Team Member | No team management, no audit log; client work only | As expected | ✅ | live results |
| 12 | Client Admin / Client Team Member | Admin: billing; Team Member: no billing, staff pages blocked | As expected | ✅ | live results |
| 13 | Admin password reset | Old session revoked; temporary password forces a change | As expected | ✅ | live results |
| 14 | Session expiry | Expired session → /login | `/dashboard` before, `/login` after expiring it in the DB | ✅ | Supabase connector + browser, run `zra6t` |
| 15 | Sign out everywhere | All sessions end | As expected | ✅ | live results |
| 16 | Forgot / reset | Honest without email; bad token rejected | As expected | ✅ | screenshot 44 |
| 17 | Logout → login again | Works through the real menu | As expected | ✅ | live results |
| 18 | Mobile | No horizontal overflow on login/dashboard/leads/settings | As expected | ✅ | screenshots 46, 47 |
| 19 | Page errors / CSP | 0 | 0 | ✅ | live results |

## 5. RLS and security findings

- **RLS on real staging Supabase:** all **6/6** SQL suites pass (catalog, isolation, growth_os, phase2, hardening, roles), all after migration 7.
- **Fixed this phase** (details in SECURITY_AUDIT.md):
  - **P5-1 (Medium):** X-Forwarded-For brute-force bypass.
  - **P5-2 (Medium, availability):** detail pages 404/crash on Hostinger.
  - **P5-3 (Low):** functions executable by PUBLIC. The catalog guard is shown failing before the fix and passing after.
  - **P5-4 (Low, design):** least-privilege DB login.
- **Exposure checks (staging):**
  - 0 anon/PUBLIC table grants and 0 function grants.
  - Secrets: 0 names and no DB password in browser bundles.
  - Supabase advisor: only intentional deny-all INFO items, plus one Supabase-Auth warning that doesn't apply.
- **Open:** Critical 0 · High 0 · Medium 0 · Low: in-memory rate limits (reset on the 5-min idle restart), inline-style CSP, no staff 2FA, global job logs, AI prompt-injection risk limited to text, redirect warning in logs.

## 6. Test results (actual counts, this phase)

| Suite | Where | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| Unit (vitest) | local | all pass | **54/54** | ✅ | run output |
| TypeScript | local | 0 errors | 0 | ✅ | run output |
| ESLint | local | 0 errors | 0 errors (2 old warnings) | ✅ | run output |
| Production build (`build:webpack`) | local + Hostinger | succeeds, no bracketed assets | succeeds; guard passes | ✅ | Hostinger build `61934f3` completed |
| `npm audit --omit=dev` | local | 0 | 0 vulnerabilities | ✅ | run output |
| RLS SQL suites | local | 6/6 | **6/6** | ✅ | `node scripts/db.mjs rls-test` |
| RLS SQL suites | **staging Supabase** | 6/6 | **6/6** | ✅ | Supabase connector |
| Browser: auth & roles | local (least-privilege login) | 22/22 | **22/22** | ✅ | run log |
| Browser: core flows | local (least-privilege login) | 25/25 | **25/25** | ✅ | run log |
| Browser: Phase 2 | local (least-privilege login) | 16/16 | **16/16** | ✅ | run log |
| Browser: dealership pilot | local (least-privilege login) | 13/13 | **13/13** | ✅ | run log |
| Browser: auth & roles | **live staging** | 22 | **20 passed + 2 skipped → both verified live separately** | ✅ | `docs/e2e-auth-live-results.json` |
| Browser: core flows | **live staging** | 25/25 | **25/25** (twice, last after migration 7) | ✅ | `docs/e2e-core-live-results.json` |
| Browser: Phase 2 | live staging | 16/16 | **Not run**: the runner needs direct Postgres; the sandbox proxy only carries HTTPS | ⛔ | — |
| Browser: dealership pilot | live staging | 13/13 | **Not run** (same reason) | ⛔ | — |
| Webhooks fail closed (no secrets on staging) | live | 503 / 403 / 404 / 400 | razorpay/resend/voice/whatsapp 503; WA verify 403; bad lead token 404; bad unsubscribe 400 | ✅ | curl |

"Local" means a production webpack build connected **as the same least-privilege login** used on staging (role mirrored locally).

## 7. Live browser testing evidence

- **Runs:** auth `0klhq` (final) and `ze98y`/`zra6t` (earlier, during fixes); core suite twice.
- **Screenshots:** in `docs/screenshots/`. 40–47 are from the live staging run.
- **Test data:** isolated (`… (test RUN)`, `.test` / `.invalid` emails). After each run, checked to be test-only and deleted. **Staging now holds 0 agencies, 0 logins, 0 clients**, and `/setup` is open for you.

## 8. Integration status (live)

| Provider | Credential present? | Status shown | Read-only test | Switch on/off |
|---|---|---|---|---|
| Anthropic, WhatsApp, Resend, Meta Ads, Google Ads, Razorpay, ElevenLabs | **No** (none configured) | **Credentials required** (all 7) | Not possible without credentials | ✅ Verified live (WhatsApp off → Disabled → on) |

- No provider shows Connected; that's asserted in the live core suite.
- No real message, email, payment, ad change or call was made.

## 9. Hostinger deployment verification

| Item | Result |
|---|---|
| Directory | `/home/…/domains/engaged-slateblue-quetzal-61.hostingersite.com` (versioned builds under `hbuilds/`) |
| Node | 22 ✅ · Build `build:webpack` ✅ (stored default) · Start: Hostinger "Next.js standalone server output" ✅ |
| Env vars | 6 present (names only) ✅ |
| Database | Connected ✅ · Health `ok` ✅ · Cron every 15 min ✅ |
| SSL | `active`, HTTPS redirect enabled ✅ (Hostinger SSL API) |
| Headers | HSTS, CSP (nonce), X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy ✅ |
| Static assets | ✅ after the bracket fix (P5-2) |
| Logs | Runtime logs readable; only the harmless redirect warning + `lsnode` idle exits |
| Deployed = repo | Final deploy of HEAD is recorded in §12 |
| `crm.scapemedia.in`, `scapemedia.in`, DNS | **Untouched** |

## 10. Remaining blockers

1. **Phase 2 + pilot suites, live:** the test runner must query the database directly, and this sandbox's proxy can't carry Postgres. To close it:
   - run them from a computer that can reach Supabase (commands in §13), or
   - give a Supabase access token through the secure form so the runner can use Supabase's HTTPS SQL API. This is a broad, account-wide token, so I don't recommend it by default.
2. **Your Super Admin** isn't created yet (by design; user action).
3. **Backups before the 13 Dec hosting expiry** (user action, BACKUP_AND_CONTINUITY.md).

## 11. Backup and continuity

- **Hosting:** verified **non_renewing, expires 13 Dec 2026**.
- **Growth OS data:** lives in Supabase, so it survives a hosting lapse.
- **Existing CRM, website files and DNS:** need hPanel downloads before 13 Dec.
- **Full checklist:** BACKUP_AND_CONTINUITY.md.
- **Hosting decision:** nothing was renewed or purchased.

## 12. Git and deployment references

**Commits (all pushed):**

| Commit | Change |
|---|---|
| `44a1a81` | Least-privilege login + `create_login_user` |
| `1ac1698` | Health diagnostics + DB timeouts |
| `628b2a5` | Bracketed-chunk 404 fix + build guard |
| `61934f3` | X-Forwarded-For brute-force fix |
| `d875b7a` | Function-grant hardening + suite proxy support |
| (docs commit) | This report |

- **Hostinger builds:** `61934f3` completed (app code identical to HEAD); the final redeploy of HEAD is noted in the hand-off message.
- **Supabase staging migrations:** `login_user_fn`, `function_grants`.

## 13. Your actions

1. **Create your Super Admin:**
   - Open https://engaged-slateblue-quetzal-61.hostingersite.com/setup.
   - Paste the setup key from the private file `staging-hpanel-env.txt` in this session's scratchpad (`SETUP_TOKEN=` line), then choose your own email and a 12+ character password.
   - Then tell me, and I'll remove `SETUP_TOKEN` from Hostinger through the API, keeping the other 5 variables. You can also do it in hPanel.
2. **Save the secrets** from that file to your password manager. The scratchpad can be cleared.
3. **Before 13 Dec:**
   - In hPanel, download the files + database backups (existing CRM MySQL) and export the DNS zone.
   - Decide on renewal.
4. **Optional, to close the last live gap:** from a computer with Node 22 and this repo, run:
   - `BASE_URL=<staging> OWNER_EMAIL=<owner> OWNER_PASSWORD=<pw> DATABASE_URL=<staging pooler URL> npm run test:e2e:phase2`
   - then the same command with `test:e2e:pilot`.

   Use a throwaway test owner, not your real account. Or ask me to request a Supabase token instead.
5. **Approve** `growth.scapemedia.in` when you want the permanent domain. `crm.scapemedia.in` stays the existing CRM.
