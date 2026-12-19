# Subscription & entitlement engine

**Date:** 1 Dec 2026 · **Staging:** deployed `c65feb7`, migration `20261207000001_entitlements.sql` applied (11 migrations, 36 tables, RLS guard passes)

## What the Super Admin controls (no developer needed)

| Control | Where | Effect |
|---|---|---|
| Plans: name, type, price (₹0 = free), monthly/quarterly/annual, trial days, grace days, expiry policy, modules, limits | Billing → New plan / Edit | Changes apply to every client on the plan immediately |
| Suggested catalogue (Free Trial, Starter ₹4,999, Growth ₹9,999, Professional ₹19,999, Enterprise ₹39,999) | Billing → Add suggested plans | Suggestions only; edit freely |
| Assign a plan: free trial or active (paid offline / complimentary, optional end date) | Client → Plan & access | Replaces the previous manual plan (upgrade/downgrade) |
| Recurring card/UPI billing | Billing → New subscription (Razorpay) | Needs Razorpay keys; access follows signed webhooks |
| Cancel | Client → Plan & access → Cancel | Razorpay: at cycle end. Manual: access until paid-through date |
| Per-client override: each module Always on / Always off / Follow plan, any limit, optional end date, reason | Client → Plan & access → Override | Audited; ignored after its end date |
| Suspend / reactivate | Client → Plan & access → Account status | Portal and paid features stop at once; data kept; Billing stays reachable |
| Revenue: MRR, ARR, active / trial / grace / expired counts, trials ending in 7 days, client access list | Billing | Computed from the same rules that enforce access |

## Modules and limits

- **Client portal:** Performance reports · Website traffic (GA4) · Appointments · Lead list (new client page) · Content approvals
- **Lead generation:** Lead forms & landing pages
- **Automation & AI:** Automations · AI lead qualification
- **Communication:** WhatsApp · Email · AI voice calls
- **Marketing:** Ads sync (Meta / Google)

**Limits:**
- **Hard limits** (blocked when reached): client portal logins, lead forms, automations.
- **Soft limit** (shown and flagged, never blocks a lead): leads per month.

## Access rules (one resolver, `src/lib/entitlements.ts`)

1. **Suspended** client: nothing, except Billing.
2. **Subscription state:**
   - Active, trial or grace period: everything in the plan.
   - Expired: the plan's policy applies.
     - Read-only: view modules stay; actions, messaging and AI stop.
     - Locked: everything stops.
   - Payment failed (`pending` / `halted`): grace period counted from the period end.
   - Cancelled: access until the paid period ends.
3. **Super Admin override** on top, until its end date.
4. **No plan assigned:** the access clients had before plans existed. Nothing was taken away by this release.
5. **Data:** never deleted on expiry.

## Enforcement (server-side, not just hidden buttons)

- **Portal pages:** overview, leads, content.
- **Client approval action:** checked when the client submits.
- **Agency-side work for a client:**
  - WhatsApp and email sends;
  - AI qualification and voice calls;
  - ads sync;
  - automation runs;
  - creating forms or automations;
  - public form submissions;
  - creating client logins (seat limit).
- **RLS:** only the Super Admin can write subscriptions, overrides or suspension. Agency Admins are refused (tested).

## Tests

| Suite | Result |
|---|---|
| Unit: resolver (states, grace, trial, cancel, override expiry, bad data) | 15/15 (total unit 132/132) |
| E2E local, `tests/e2e/entitlements.e2e.cjs` | **17/17**: catalogue, plan edit, assign, seat limit, client sees only entitled modules, override on/off, stale-page submit refused, staff form creation refused, grace → expired read-only, signed Razorpay webhook restores access, suspend/reactivate, Agency Admin refused by RLS, audit log |
| Regression local | core 25/25, auth 27/27, phase 2 16/16, pilot 13/13, modules 10/10, RLS 6/6 |
| Live staging (isolated QA workspace, since removed) | catalogue, plan edit, assign, seat limit, entitled-only portal, client isolation, override, **stale submit refused by the server**, suspend/reactivate: all passed. 28-screen tour, 0 page errors (`docs/SCAPEMEDIA_OS_Live_Screens.pdf`) |

## Known limits

- **Razorpay upgrades and downgrades:** to change the plan on a live Razorpay subscription, cancel it, then create the new one. Mid-cycle proration isn't automated.
- **Limits not tracked yet:** AI usage, storage and API-access limits aren't metered. Only the four limits above are enforced.
