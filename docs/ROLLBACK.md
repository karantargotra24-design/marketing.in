# Rollback procedures

Principle: **every launch step is reversible without touching `scapemedia.in` or `crm.scapemedia.in`.**

| Situation | Rollback | Data impact |
|---|---|---|
| Bad app release | hPanel → Node.js app → redeploy the previous Git commit (or `git revert` on the deploy branch, then redeploy) | None. All migrations are additive, so older code runs against the newer schema. |
| Migration failed while applying | Nothing to do: each migration runs in one transaction and applies fully or not at all | None |
| Migration applied but harmful | Stop the cron job → restore the pre-migration dump (`scripts/backup.sh` output) into a new database → point `DATABASE_URL` at it → redeploy. On a Supabase paid plan, point-in-time recovery is an alternative. | Data written after the backup is lost; take the backup immediately before migrating |
| RLS hardening (migration 4) causes an access problem | `drop policy` the specific new policy (listed in `20261201000001_rls_hardening.sql`) | None |
| Integration misbehaves (e.g. wrong WhatsApp or email sends) | Disable the related automations in Automation Studio → remove that provider's env vars in hPanel → redeploy. The feature drops to "skipped" with no code change. | None; the message log keeps the history |
| Payment webhook issues | Disable the webhook in the Razorpay dashboard; reconcile invoices manually; events are idempotent, so replays are safe | None |
| Compromised secret | Rotate it at the provider → update the env var → redeploy. For `SESSION_SECRET`: also run `delete from agency.sessions;` to sign everyone out. | Users sign in again |
| Domain or SSL problem with `os.scapemedia.in` | Delete the `os` website/subdomain in hPanel (DNS record removed) | None; the other sites are separate websites |
| Pilot abandoned | Disable the client (status: archived); export its leads to CSV for the dealer | Kept unless deleted with approval |

**Before any production change**, always:
1. `scripts/backup.sh`.
2. Note the current deployed commit SHA.
3. Confirm `/api/health`.
