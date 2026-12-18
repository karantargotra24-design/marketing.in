// Netlify scheduled function: replaces the Hostinger cron job. Every 15 minutes it calls the app's own /api/cron hook
// (automations, credential re-checks, ad sync, daily backup), authenticated with CRON_SECRET.
// Scheduled functions only run on published production deploys and stop after 30 s, so the request is cut at 28 s and
// the app is told (CRON_BUDGET_MS) to finish within ~24 s; unfinished work continues on the next run.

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
      signal: AbortSignal.timeout(28_000),
    });
    const body = await res.text();
    console.log(`scheduler: /api/cron ${res.status} in ${Date.now() - started} ms ${body.slice(0, 300)}`);
  } catch (e) {
    console.error(`scheduler: /api/cron failed after ${Date.now() - started} ms: ${e instanceof Error ? e.message : String(e)}`);
  }
};

export const config = { schedule: "*/15 * * * *" };
