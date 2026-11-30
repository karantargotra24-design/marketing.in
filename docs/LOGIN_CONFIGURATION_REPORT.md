# Admin and client login configuration (final)

**Date:** 30 Nov 2026 · **Staging:** https://engaged-slateblue-quetzal-61.hostingersite.com · **Deployed:** `815ff24`

**Status: PARTIALLY COMPLETE.** Everything is done and verified live, except signing in as the Super Admin. Only you know that password, so only you can do that check (1 minute, steps below).

## After the handover (from the audit log, checked read-only)

| Time (UTC) | Event |
|---|---|
| 13:13 | `demo@pahadiorigin.com` changed its own password, so the temporary password has been used up as designed. Its session ended afterwards, possibly because my final cleanup deleted the demo sessions. |
| 14:41 | `admin@scapemedia.in` created an automation ("speed to lead"). So the Super Admin account is in active use, through the session it signed in with at 09:14. |

## Login URLs

| Portal | URL | Notes |
|---|---|---|
| Choice page | `/login` | Shows exactly **ADMIN LOGIN** and **CLIENT LOGIN** |
| Admin | `/admin/login` → `/login/admin` | New redirect this phase; the query string is kept |
| Client | `/client/login` → `/login/client` | New redirect this phase; before this it wrongly went to the admin login |

## Accounts

| Account | Role | Workspace | State |
|---|---|---|---|
| `admin@scapemedia.in` | Super Admin (owner) | ScapeMedia | **Untouched.** Password last set by you at 09:19 UTC; `must_change_password` false; active; your 1 session intact |
| `demo@pahadiorigin.com` | Client Admin | **ScapeMedia Demo Client** (new, isolated, not a real client) | Temporary password, **must change at first sign-in**, 0 sessions |

- **Demo client email:** the brief gave `pahadiorigin.com`, which has no local part. `demo@pahadiorigin.com` was used; it can be changed.
- **Demo password:** the brief gave both a password and "generate a random one". The given password was used, as a **temporary** password that must be changed at first sign-in. It is not stored in Git, source, logs or this report.

## Live test results (all on staging)

| # | Test | Result | Evidence |
|---|---|---|---|
| 1 | Super Admin login | ⏳ **You** | Account verified read-only (role, active, password set, session). I can't sign in without your password, and I didn't reset it |
| 2 | Client Admin login | ✅ | `/client/login` → forced `/change-password` → portal shows "ScapeMedia Demo Client". Cookie HttpOnly, Secure, SameSite=Lax, 14 days |
| 3 | Wrong portal rejected | ✅ | Client credentials on ADMIN LOGIN and admin credentials on CLIENT LOGIN both give "Wrong email or password" with **no session**. An admin session opening `/portal` → `/dashboard` |
| 4 | Client restrictions | ✅ | 12 agency pages → `/portal`. Settings shows only "My account" (5 tab URLs tried, no other people listed). Export API 403. No other-client data in any raw HTML response |
| 5 | Admin permissions | ✅ (Agency Admin) | Temporary Agency Admin: clients list + 8 agency pages open. Super-Admin-only controls hidden (integration test/switch, billing events) |
| 6 | Isolation | ✅ both ways | Demo client can't see the other test client (3 portal pages + 3 deep links). The other client's admin can't see the Demo Client (4 pages) |
| 7 | Direct URL protection | ✅ | Signed out: 7 staff URLs → ADMIN LOGIN; 3 portal URLs → CLIENT LOGIN; export API 401 |
| 8 | Password change | ✅ | Before the change every page and the export are blocked. The change works; the old temporary password is then rejected |
| 9 | Session expiry | ✅ | Session expired in the DB → `/dashboard` sends to sign-in, export 403 |
| 10 | Logout and re-login | ✅ | Sign out → CLIENT LOGIN, cookie gone, `/portal` blocked; re-login → portal |
| 11 | Desktop and mobile screens | ✅ | 3 login pages × 1440 px and iPhone 13: correct labels, 0 overflow, 0 console errors. Screenshots 50–54 |

**About the first run:** 5 checks failed, all because of the test script (it read the URL before the client-side redirect, the sign-out button is inside the account menu, an expectation was wrong). They passed after fixing the script. **No app defect was found.**

## Test data cleanup (verified by query)

- **Deleted:**
  - temporary Agency Admin `qa-admin-81ea07@scapemedia.test`;
  - temporary client admin `qa-client-81ea07@scapemedia.test`;
  - "QA Isolation Client (test 81ea07)" with its pipeline and lead;
  - all their sessions.
- **Demo account reset:** after testing it was set back to the temporary password with forced change, and all its sessions were revoked. A final live sign-in check reached `/change-password`; that session was then deleted too.
- **Staging now holds:** 2 logins (Super Admin + Demo Client Admin), 1 client (ScapeMedia Demo Client), 0 `.test` accounts, 0 QA leads.
- **Audit log:** entries from the test logins stay, because the log is append-only by design.

## Your step to reach COMPLETE

1. Open `/admin/login`, sign in as `admin@scapemedia.in` → you should land on `/dashboard`.
2. Open **Clients**: you should see **ScapeMedia Demo Client**.
3. Account menu → **Sign out** → you should land on ADMIN LOGIN.

## Low-priority notes (not fixed, no security impact)

- A stale or expired cookie on a staff page lands on `/login` (the choice page), not directly on `/login/admin`.
- With a stale cookie, the export API answers 403 instead of 401.
