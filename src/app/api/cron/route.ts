import crypto from "node:crypto";
import { asSystem } from "@/db/sql";
import { runJob } from "@/lib/log";
import { runScheduledChecks } from "@/services/automationEngine";
import { syncAllAds } from "@/services/adsSync";
import { verifyAllIntegrations } from "@/integrations/record";

/**
 * Scheduler hook: POST every 15 min with `Authorization: Bearer $CRON_SECRET`.
 * Runs automation checks every call; ad sync at most every 6 hours; integration re-verification (read-only) once a day. Each job is recorded in agency.job_runs.
 * Whole run is budgeted to ~90 s because Hostinger stops requests after 120 s; unfinished work continues next run.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || secret.length < 16 || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret)))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  const started = Date.now();
  const budget = started + 90_000; // hosting request limit is 120 s
  const automations = await runJob("automations.scheduled", () => runScheduledChecks(started + 50_000));
  const [last] = await asSystem((tx) => tx<{ at: Date | null }[]>`select max(created_at) as at from agency.job_runs where job = 'ads.sync' and status = 'success'`);
  const ads = !last?.at || Date.now() - new Date(last.at).getTime() > 6 * 3600e3 ? await runJob("ads.sync", () => syncAllAds(budget)) : { skipped: "ran in the last 6h" };
  const [lastVerify] = await asSystem((tx) => tx<{ at: Date | null }[]>`select max(created_at) as at from agency.job_runs where job = 'integrations.verify' and status = 'success'`);
  const integrations = Date.now() < budget - 20_000 && (!lastVerify?.at || Date.now() - new Date(lastVerify.at).getTime() > 24 * 3600e3)
    ? await runJob("integrations.verify", () => verifyAllIntegrations(budget)) : { skipped: "ran in the last 24h or no time left" };
  await asSystem((tx) => tx`delete from agency.sessions where expires_at < now()`);
  return Response.json({ ok: true, automations, ads, integrations, ms: Date.now() - started });
}
