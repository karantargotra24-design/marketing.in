import { asUser, db } from "@/db/sql";
import type { SessionUser } from "@/services/auth";
import { aiConfigured } from "@/integrations/ai";
import { formatDateTime } from "@/lib/format";
import { nowMs } from "@/lib/clock";
import { Badge, Card, CardHeader, Stat } from "@/ui/kit";
import { KEEP, backupLocation, listBackups } from "@/services/backupStore";
import { BackupNowButton } from "./SettingsForms";

/** Owner-only operations view: database, scheduler, errors, AI usage, messaging and sync health. */
export async function SystemPanel({ u }: { u: SessionUser }) {
  const t = nowMs(); await db()`select 1`; const latency = nowMs() - t;
  const migrations = await db()<{ name: string; applied_at: Date }[]>`select name, applied_at from public.scapeos_migrations order by name`.catch(() => []);
  const d = await asUser(u.userId, async (tx) => ({
    migrations,
    jobs: await tx<{ id: number; job: string; status: string; error: string | null; duration_ms: number | null; created_at: Date }[]>`select id, job, status, error, duration_ms, created_at from agency.job_runs order by created_at desc limit 15`,
    errors: await tx<{ id: number; source: string; message: string; created_at: Date }[]>`select id, source, message, created_at from agency.error_events order by created_at desc limit 15`,
    ai: await tx<{ day: Date; replies: number; errors: number; tokens_in: number; tokens_out: number }[]>`select * from agency.ai_usage(30)`,
    msgs: await tx<{ channel: string; status: string; n: number }[]>`select channel, status, count(*)::int as n from agency.messages where created_at > now() - interval '7 days' group by 1, 2 order by 1, 3 desc`,
    lastBackup: (await tx<{ created_at: Date; detail: { bytes?: number } }[]>`select created_at, detail from agency.job_runs where job in ('backup', 'backup.auto', 'backup.manual') and status = 'success' order by created_at desc limit 1`)[0] ?? null,
    payments: (await tx<{ n: number; last: Date | null; unknown: number }[]>`select count(*)::int as n, max(created_at) as last, count(*) filter (where result like 'unknown%')::int as unknown
      from agency.billing_events where created_at > now() - interval '30 days'`)[0],
    syncs: await tx<{ provider: string; status: string; rows: number; error: string | null; started_at: Date }[]>`select provider, status, rows, error, started_at from agency.sync_runs order by started_at desc limit 10`,
  }));
  const stored = await listBackups(u.agencyId);
  const lastJob = d.jobs[0]?.created_at;
  const cronStale = !lastJob || nowMs() - new Date(lastJob).getTime() > 150 * 60e3; // hourly scheduler + one missed run
  const ai = d.ai.reduce((s, r) => ({ replies: s.replies + Number(r.replies), errors: s.errors + Number(r.errors), tokens: s.tokens + Number(r.tokens_in) + Number(r.tokens_out) }), { replies: 0, errors: 0, tokens: 0 });
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Last verified backup" value={d.lastBackup ? formatDateTime(d.lastBackup.created_at) : "None recorded"}
          sub={d.lastBackup ? `${Math.max(1, Math.round((d.lastBackup.detail.bytes ?? 0) / 1024))} KB · automatic, daily` : "The first automatic backup runs within a day"} />
        <Stat label="Payment webhooks (30 days)" value={d.payments.n} sub={d.payments.last ? `last ${formatDateTime(d.payments.last)}${d.payments.unknown ? ` · ${d.payments.unknown} unmatched` : ""}` : "none received"} />
        <Stat label="Application" value="Running" sub={`Node ${process.version} · ${process.env.NODE_ENV}`} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Database" value={`${latency} ms`} sub={`${d.migrations.length} migrations applied`} />
        <Stat label="Scheduler" value={cronStale ? "Stale" : "OK"} sub={lastJob ? `last run ${formatDateTime(lastJob)}` : "never ran: set up the cron job"} />
        <Stat label="Errors (latest 15)" value={d.errors.length} sub={d.errors[0] ? `last ${formatDateTime(d.errors[0].created_at)}` : "none recorded"} />
        <Stat label="AI (30 days)" value={ai.replies} sub={aiConfigured() ? `${ai.tokens.toLocaleString("en-IN")} tokens · ${ai.errors} errors` : "No AI provider connected"} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden"><CardHeader title="Scheduled jobs" description="POST /api/cron hourly" />
          <ul className="divide-y divide-line text-[12.5px]">{d.jobs.length === 0 && <li className="px-5 py-4 text-muted">No runs yet.</li>}
            {d.jobs.map((j) => <li key={j.id} className="flex items-center justify-between gap-2 px-5 py-2"><span><Badge tone={j.status === "success" ? "good" : "bad"}>{j.status}</Badge> <code>{j.job}</code>{j.error && <span className="ml-1 text-bad">{j.error}</span>}</span><span className="text-faint">{j.duration_ms} ms · {formatDateTime(j.created_at)}</span></li>)}</ul></Card>
        <Card className="overflow-hidden"><CardHeader title="Error log" description="Server errors (secrets redacted)" />
          <ul className="divide-y divide-line text-[12.5px]">{d.errors.length === 0 && <li className="px-5 py-4 text-muted">No errors recorded.</li>}
            {d.errors.map((e) => <li key={e.id} className="px-5 py-2"><code>{e.source}</code> <span className="text-faint">{formatDateTime(e.created_at)}</span><p className="truncate text-muted">{e.message}</p></li>)}</ul></Card>
        <Card className="overflow-hidden"><CardHeader title="Messaging (7 days)" description="WhatsApp + email delivery outcomes" />
          <ul className="divide-y divide-line text-[12.5px]">{d.msgs.length === 0 && <li className="px-5 py-4 text-muted">No messages.</li>}
            {d.msgs.map((m) => <li key={m.channel + m.status} className="flex justify-between px-5 py-2"><span>{m.channel} · <Badge tone={["delivered", "read", "received"].includes(m.status) ? "good" : ["failed", "bounced", "complained"].includes(m.status) ? "bad" : "neutral"}>{m.status}</Badge></span><span className="num">{m.n}</span></li>)}</ul></Card>
        <Card className="overflow-hidden"><CardHeader title="Ad sync runs" />
          <ul className="divide-y divide-line text-[12.5px]">{d.syncs.length === 0 && <li className="px-5 py-4 text-muted">No syncs yet.</li>}
            {d.syncs.map((s, i) => <li key={i} className="px-5 py-2"><Badge tone={s.status === "success" ? "good" : s.status === "failed" ? "bad" : "warn"}>{s.provider} · {s.status}</Badge> <span className="text-faint">{formatDateTime(s.started_at)} · {s.rows} rows</span>{s.error && <p className="text-muted">{s.error}</p>}</li>)}</ul></Card>
      </div>
      <Card>
        <CardHeader title="Backup" description={`Automatic daily copy in ${backupLocation()} · last ${KEEP} kept`} />
        <div className="flex flex-col gap-2 px-5 py-4 text-[13px]">
          <ul className="divide-y divide-line rounded-lg border border-line">{stored.length === 0 && <li className="px-3 py-2 text-muted">No stored backups yet. The first one runs automatically within a day, or use Back up now.</li>}
            {stored.map((b) => <li key={b.name} className="flex items-center justify-between gap-2 px-3 py-1.5"><span>{formatDateTime(b.created_at)} <span className="text-faint">· {Math.max(1, Math.round(b.bytes / 1024))} KB</span></span>
              <a href={`/api/backup?file=${encodeURIComponent(b.name)}`} className="text-[12.5px] underline" download>Download</a></li>)}</ul>
          <BackupNowButton />
          <p>Each backup is a complete copy of this workspace (clients, leads, pipeline, tasks, content, campaigns, automations, billing records, team and logins). Restore it into a fresh database with <code>scripts/restore-backup.mjs</code>.</p>
          <p className="text-warn">The file contains personal data and password hashes. Store it encrypted and off-site (for example an encrypted drive or password-manager attachment). Never email it.</p>
          <div><a href="/api/backup" className="inline-flex rounded-lg border border-line px-3 py-1.5 font-medium hover:bg-surface-2" download>Download a fresh copy</a> <span className="text-[12px] text-muted">Keep one off the server too (encrypted drive) in case the hosting account itself is lost.</span></div>
        </div>
      </Card>
      <Card><CardHeader title="Applied migrations" /><ul className="px-5 py-3 text-[12.5px]">{d.migrations.map((m) => <li key={m.name}><code>{m.name}</code> <span className="text-faint">· {formatDateTime(m.applied_at)}</span></li>)}</ul></Card>
    </div>
  );
}
