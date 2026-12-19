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

/**
 * Atomically claims a periodic job so overlapping scheduler calls can't run it twice. Uses a transaction-scoped advisory lock
 * (safe with the transaction pooler) around "last claim older than interval?" + insert. Returns a release function that drops
 * the claim (call it when the job failed, so the next scheduler tick retries), or null when another run already holds it.
 * A claim whose run never finished (the host stopped it mid-run, so it neither succeeded nor released) blocks the job only
 * for CLAIM_TTL_MS, not for the whole interval: the next tick after that retries it.
 */
const CLAIM_TTL_MS = 30 * 60e3;
export async function claimJob(job: string, intervalMs: number): Promise<null | (() => Promise<void>)> {
  const name = `${job}.claim`;
  const id = await asSystem(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${name}))`;
    const [last] = await tx<{ ok: Date | null; claim: Date | null }[]>`
      select (select max(created_at) from agency.job_runs where job = ${job} and status = 'success') as ok,
             (select max(created_at) from agency.job_runs where job = ${name}) as claim`;
    const age = (d: Date | null) => (d ? Date.now() - new Date(d).getTime() : Infinity);
    if (age(last.ok) < intervalMs || age(last.claim) < Math.min(intervalMs, CLAIM_TTL_MS)) return null;
    const [row] = await tx<{ id: number | string }[]>`insert into agency.job_runs (job, status, detail) values (${name}, 'success', ${tx.json({ claimed: true } as never)}) returning id`;
    return row.id;
  });
  return id === null ? null : async () => { await asSystem((tx) => tx`delete from agency.job_runs where id = ${id}`); };
}
