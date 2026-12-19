import crypto from "node:crypto";
import { db } from "@/db/sql";
import { readServerEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Public: {ok, db}. With `Authorization: Bearer $HEALTH_TOKEN` (for uptime monitors) also returns
 * DB latency, applied migrations, last cron run and errors in the last 24h. Never returns secrets.
 */
export async function GET(req: Request) {
  const env = readServerEnv();
  if (!env.ok) return Response.json({ ok: false, error: "not configured" }, { status: 503 });
  const token = process.env.HEALTH_TOKEN, given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const detailed = Boolean(token && given.length === token.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token)));
  const t = Date.now();
  try {
    await db()`select 1`;
    const latencyMs = Date.now() - t;
    if (!detailed) return Response.json({ ok: true, db: "up" });
    const [m] = await db()<{ n: number; last: string }[]>`select count(*)::int as n, max(name) as last from public.scapeos_migrations`;
    const [cron] = await db()<{ at: Date | null; failed24h: number }[]>`select max(created_at) as at, count(*) filter (where status = 'failed' and created_at > now() - interval '1 day')::int as failed24h from agency.job_runs`;
    const [err] = await db()<{ n: number }[]>`select count(*)::int as n from agency.error_events where created_at > now() - interval '1 day'`;
    const cronStale = !cron.at || Date.now() - new Date(cron.at).getTime() > 150 * 60e3; // hourly scheduler + one missed run
    return Response.json({ ok: !cronStale, db: "up", latencyMs, migrations: m, lastCronAt: cron.at, cronStale, jobFailures24h: cron.failed24h, errors24h: err.n },
      { status: cronStale ? 503 : 200 });
  } catch (e) {
    const reason = dbErrorReason(e);
    console.error(JSON.stringify({ level: "error", source: "health.db", ...reason })); // no connection string, no credentials
    return Response.json(detailed ? { ok: false, db: "down", ...reason } : { ok: false, db: "down" }, { status: 503 });
  }
}

/** Error class for operators: a code and a short message with anything URL- or credential-like removed. */
function dbErrorReason(e: unknown): { code: string; message: string } {
  const err = e as { code?: string; message?: string };
  const message = String(err?.message ?? "unknown").replace(/\w+:\/\/\S+/g, "<url>").replace(/password[^,;]*/gi, "password <redacted>").slice(0, 160);
  return { code: String(err?.code ?? "UNKNOWN").slice(0, 40), message };
}
