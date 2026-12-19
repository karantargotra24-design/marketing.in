// Netlify scheduled function: replaces the Hostinger cron job. Every hour it calls the app's own /api/cron hook
// (automations, credential re-checks, ad sync, daily backup), authenticated with CRON_SECRET.
// Scheduled functions only run on published production deploys. Netlify's scheduler gives up on this function after ~15 s
// (observed: 499, then a retry of the whole run), so it stops waiting after 12 s and returns normally: /api/cron runs in its
// own invocation, keeps going and records every job in agency.job_runs. The app is told (CRON_BUDGET_MS, 10 s on Netlify)
// to wrap up well inside that; unfinished work continues on the next run.

type Ctx = { site?: { name?: string; url?: string } };
const env = (k: string): string | undefined =>
  (globalThis as { Netlify?: { env: { get(k: string): string | undefined } } }).Netlify?.env.get(k) ?? process.env[k];

export default async (_req: Request, context: Ctx) => {
  const secret = env("CRON_SECRET");
  if (!secret) { console.error("scheduler: CRON_SECRET is not set"); return; }
  // The site's own netlify.app address always resolves, even before the custom domain's DNS is in place.
  const base = env("SCHEDULER_URL") || (context.site?.name ? `https://${context.site.name}.netlify.app` : context.site?.url);
  if (!base) { console.error("scheduler: no site URL"); return; }
  const started = Date.now();
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/api/cron`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "user-agent": "scapemedia-os-scheduler" },
      signal: AbortSignal.timeout(12_000),
    });
    const body = await res.text();
    console.log(`scheduler: /api/cron ${res.status} in ${Date.now() - started} ms ${body.slice(0, 300)}`);
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") { console.log(`scheduler: /api/cron still running after ${Date.now() - started} ms; results go to job_runs`); return; }
    console.error(`scheduler: /api/cron failed after ${Date.now() - started} ms: ${e instanceof Error ? e.message : String(e)}`);
  }
};

// Hourly, not every 15 min: each run costs function compute (Netlify credits; ~1 GB x ~10-25 s), and on the Free plan a
// 15-minute schedule alone would use more than the monthly allowance. Lead-triggered automations run instantly, not here.
export const config = { schedule: "0 * * * *" };
