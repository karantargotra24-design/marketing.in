import "server-only";
import { asSystem } from "@/db/sql";

type Ctx = Record<string, unknown>;
const REDACT = /(token|secret|password|authorization|api[_-]?key|cookie)/i;
const clean = (c: Ctx) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, REDACT.test(k) ? "[redacted]" : v]));

/** Structured JSON logs (stdout → host log viewer). Secrets are redacted by key name. */
export const log = {
  info: (msg: string, ctx: Ctx = {}) => console.log(JSON.stringify({ level: "info", msg, ...clean(ctx), at: new Date().toISOString() })),
  warn: (msg: string, ctx: Ctx = {}) => console.warn(JSON.stringify({ level: "warn", msg, ...clean(ctx), at: new Date().toISOString() })),
  /** Logs and stores the error in agency.error_events (shown on Settings → System). Never throws. */
  async error(source: string, err: unknown, ctx: Ctx & { agencyId?: string | null } = {}) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
    const { agencyId, ...rest } = ctx;
    console.error(JSON.stringify({ level: "error", source, msg: message, ...clean(rest), at: new Date().toISOString() }));
    try {
      await asSystem((tx) => tx`insert into agency.error_events (agency_id, source, message, context) values (${agencyId ?? null}, ${source.slice(0, 80)}, ${message}, ${tx.json(clean(rest) as never)})`);
    } catch { /* database down: stdout log above is the fallback */ }
  },
};

/** Runs a scheduled job and records success/failure + duration in agency.job_runs. */
export async function runJob<T extends Record<string, unknown>>(job: string, fn: () => Promise<T>): Promise<T | { error: string }> {
  const t = Date.now();
  try {
    const detail = await fn();
    await asSystem((tx) => tx`insert into agency.job_runs (job, status, detail, duration_ms) values (${job}, 'success', ${tx.json(detail as never)}, ${Date.now() - t})`);
    return detail;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await asSystem((tx) => tx`insert into agency.job_runs (job, status, error, duration_ms) values (${job}, 'failed', ${msg.slice(0, 2000)}, ${Date.now() - t})`).catch(() => {});
    await log.error(`job:${job}`, e);
    return { error: msg };
  }
}
