import crypto from "node:crypto";
import { asSystem } from "@/db/sql";
import { claimJob, runJob } from "@/lib/log";
import { runScheduledChecks } from "@/services/automationEngine";
import { syncAllAds } from "@/services/adsSync";
import { verifyAllIntegrations, verifyChangedCredentials } from "@/integrations/record";
import { runScheduledBackups } from "@/services/backupStore";
import { pruneWebhookEvents } from "@/services/whatsapp";

/**
 * Scheduler hook: POST every 15-60 min (hourly on Netlify) with `Authorization: Bearer $CRON_SECRET`.
 * Runs automation checks and changed-credential verification every call; ad sync at most every 6 hours; full integration
 * re-verification (read-only) and a workspace backup to the hosting disk once a day. Each job is recorded in agency.job_runs.
 * Whole run is time-budgeted (CRON_BUDGET_MS, default 90 s for a plain Node host; 10000 on Netlify, whose scheduler gives up
 * after ~15 s); unfinished work continues on the next run.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || secret.length < 16 || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret)))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  const started = Date.now();
  const total = Math.min(Math.max(Number(process.env.CRON_BUDGET_MS) || 90_000, 10_000), 110_000);
  const budget = started + total;
  const automations = await runJob("automations.scheduled", () => runScheduledChecks(started + Math.round(total * 0.55)));
  // Periodic jobs are claimed atomically, so overlapping scheduler calls never run them twice; a failed run releases its claim.
  // At most ONE periodic job runs per call, so each gets the rest of the budget (a host that cuts the call short, like a
  // Netlify scheduled function at 30 s, then never stops one halfway); the others run on the next ticks.
  let ranPeriodic = false;
  const periodic = async (job: string, everyMs: number, fn: () => Promise<Record<string, unknown>>) => {
    if (ranPeriodic) return { skipped: "another periodic job ran in this call" };
    if (Date.now() > budget - Math.round(total * 0.2)) return { skipped: "no time left in this run" };
    const release = await claimJob(job, everyMs);
    if (!release) return { skipped: "already ran (or is running) in this interval" };
    ranPeriodic = true;
    const r = await runJob(job, fn);
    if ("error" in r) await release();
    return r;
  };
  // New or rotated credentials are verified on the next tick (no provider call when nothing changed).
  const changed = await runJob("integrations.changed", () => verifyChangedCredentials(budget - Math.round(total * 0.3)));
  const ads = await periodic("ads.sync", 6 * 3600e3, () => syncAllAds(budget));
  const integrations = await periodic("integrations.verify", 24 * 3600e3, () => verifyAllIntegrations(budget));
  const backup = await periodic("backup.auto", 24 * 3600e3, () => runScheduledBackups(budget - Math.round(total * 0.1)));
  await periodic("webhooks.prune", 24 * 3600e3, pruneWebhookEvents);
  await asSystem((tx) => tx`delete from agency.sessions where expires_at < now()`);
  return Response.json({ ok: true, automations, changed, ads, integrations, backup: "error" in backup ? backup : { skipped: (backup as { skipped?: string }).skipped, bytes: (backup as { bytes?: number }).bytes }, ms: Date.now() - started });
}
