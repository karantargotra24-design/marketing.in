# CRM lead follow-up release

Prepared 1 December 2026 on `release/crm-follow-up`, based on `ad9c87f`, the last explicitly documented Hostinger staging commit. Confirm the current deployment in Hostinger before deploying this branch. If the deployed commit differs, apply the CRM change to that commit and rerun the release checks.

The same follow-up filters now govern the staff lead list and CSV export. Overdue uses the current time, and Due by today ends at the next midnight in India Standard Time. Only open leads enter either queue. The scheduled date stays on the lead record after closing. This change requires no migration.

## Verification

- Node.js 22.23.5 Hostinger Webpack build and standalone asset check passed.
- TypeScript passed. ESLint reported zero errors and seven warnings outside the CRM change.
- All 118 unit tests and six PostgreSQL row-level security suites passed.
- Chromium passed staff sign-in, overdue and due-today filters, the midnight boundary, stage transition, matching CSV, cross-agency isolation, signed-out and client-portal rejection, and export audit logging. The test ran against the standalone build with an isolated local database and cleaned up its fixtures.

To repeat the browser test, provide the existing Playwright test runner and Chromium. Set `BASE_URL` to the local app and `CRM_TEST_DATABASE_URL` to its migrated disposable PostgreSQL database with fixture-write access. Run `node --test tests/e2e/crm-follow-up.e2e.cjs`. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` if using system Chromium.

## Private staging

The public health endpoint returned database up. Deployment and the authenticated staging smoke test are pending authorized Hostinger access. Record the actual previous and new deployment commits during release. Use the existing [rollback guide](docs/ROLLBACK.md) if the staging smoke test fails.
