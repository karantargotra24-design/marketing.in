import crypto from "node:crypto";
import { runScheduledChecks } from "@/services/automationEngine";

/** Scheduler hook: call every 15 min with `Authorization: Bearer $CRON_SECRET` (cron-job.org, Hostinger cron, Netlify scheduled fn). */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!secret || secret.length < 16 || given.length !== secret.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret)))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  const started = Date.now();
  const r = await runScheduledChecks();
  return Response.json({ ok: true, ...r, ms: Date.now() - started });
}
