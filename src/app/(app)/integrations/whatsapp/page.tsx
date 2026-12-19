import { Check, X } from "lucide-react";
import { asSystem } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { loadWaSettings, whatsappConfigured } from "@/services/messaging";
import { diagnostics, wabaIdFrom, webhookHealth } from "@/services/whatsapp";
import { effectiveMode, PRODUCTION_PHRASE, productionUnlocked } from "@/lib/whatsappRules";
import { hasEnv } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, CardHeader, Notice, PageHeader } from "@/ui/kit";
import { CopyButton } from "@/ui/forms";
import { TestButton } from "../TestButton";
import { ModeForm, SettingsForm, SyncTemplatesButton, TestMessageForm } from "./Forms";

export const metadata = { title: "WhatsApp" };

const OUTCOME_TONE: Record<string, "good" | "info" | "warn" | "bad" | "neutral"> = { processed: "good", duplicate: "neutral", received: "info", rejected: "warn", error: "bad" };
const MSG_TONE: Record<string, "good" | "info" | "warn" | "bad" | "neutral"> = { sent: "info", delivered: "good", read: "good", failed: "bad", skipped: "warn", queued: "neutral" };

/**
 * WhatsApp Cloud API control panel: connection, test/production mode, test recipients, a test message to your own phone,
 * webhook health, templates and a fix-it checklist. Everyone on the team can see it; only the Super Admin changes it.
 */
export default async function WhatsAppSettings() {
  const u = await requireStaff();
  const owner = u.role === "owner";
  const d = await asSystem(async (tx) => {
    const s = await loadWaSettings(tx, u.agencyId);
    const [conn] = await tx<{ enabled: boolean; last_tested_at: Date | null; last_test_ok: boolean | null; last_error: string | null; config: { detail?: string; warnings?: string[] } | null }[]>`
      select enabled, last_tested_at, last_test_ok, last_error, config from agency.integrations where agency_id = ${u.agencyId} and provider = 'whatsapp'`;
    const health = await webhookHealth(tx);
    const events = owner ? await tx<{ id: number; outcome: string; summary: Record<string, number>; error: string | null; received_at: Date }[]>`
      select id, outcome, summary, error, received_at from agency.webhook_events where provider = 'whatsapp' and (agency_id = ${u.agencyId} or agency_id is null) order by received_at desc limit 10` : [];
    const tests = await tx<{ id: string; to_addr: string | null; template: string | null; status: string; error: string | null; created_at: Date }[]>`
      select id, to_addr, template, status, error, created_at from agency.messages where agency_id = ${u.agencyId} and channel = 'whatsapp' and lead_id is null order by created_at desc limit 8`;
    const templates = await tx<{ name: string; language: string; category: string | null; status: string; body: string | null; synced_at: Date }[]>`
      select name, language, category, status, body, synced_at from agency.whatsapp_templates where agency_id = ${u.agencyId} order by name, language`;
    const [stats] = await tx<{ in7: number; out7: number; failed7: number; skipped7: number }[]>`
      select count(*) filter (where direction = 'inbound')::int as in7, count(*) filter (where direction = 'outbound' and status in ('sent','delivered','read'))::int as out7,
             count(*) filter (where status = 'failed')::int as failed7, count(*) filter (where status = 'skipped')::int as skipped7
        from agency.messages where agency_id = ${u.agencyId} and channel = 'whatsapp' and created_at > now() - interval '7 days'`;
    return { s, conn, health, events, tests, templates, stats };
  });
  const mode = effectiveMode(d.s);
  const unlocked = productionUnlocked();
  const configured = whatsappConfigured();
  const connState = !configured ? { t: "Credentials required", tone: "warn" as const } : d.conn?.enabled === false ? { t: "Disconnected", tone: "neutral" as const }
    : !d.conn?.last_tested_at ? { t: "Not verified · run a test", tone: "info" as const } : d.conn.last_test_ok ? { t: "Connected", tone: "good" as const } : { t: "Connection failed", tone: "bad" as const };
  const appUrl = process.env.APP_URL ?? "";
  const callback = `${appUrl}/api/webhooks/whatsapp`;
  const pnid = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const checks = diagnostics(d.s, d.health);
  const todo = checks.filter((c) => !c.ok).length;

  return (
    <>
      <PageHeader title="WhatsApp Cloud API" back={{ href: "/integrations", label: "Integrations" }}
        description="Official Meta Cloud API. Start with Meta's free test number: no SIM, no paid provider. Production stays locked until you approve it."
        actions={<><Badge tone={connState.tone}>{connState.t}</Badge><Badge tone={mode === "production" ? "accent" : "info"}>{mode === "production" ? "Production mode" : "Test mode"}</Badge></>} />

      {mode === "test" && <div className="mb-5"><Notice tone="info">Test mode: messages go only to your test recipients and automations send nothing. Inbound messages, delivery statuses and the inbox work normally.</Notice></div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Connection" description="A read-only call to Meta confirms the token and phone number." actions={owner && <TestButton id="whatsapp" disabled={!configured || d.conn?.enabled === false} />} />
          <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-2 px-5 py-4 text-[13px]">
            <dt className="text-faint">Phone Number ID</dt><dd className="font-mono">{pnid ? `…${pnid.slice(-4)}` : "not set"}</dd>
            <dt className="text-faint">Business Account ID</dt><dd className="font-mono">{wabaIdFrom(d.s) ? `…${wabaIdFrom(d.s)!.slice(-4)}` : "not set"}</dd>
            <dt className="text-faint">Last test</dt><dd>{d.conn?.last_tested_at ? `${formatDateTime(d.conn.last_tested_at)} · ${d.conn.last_test_ok ? "passed" : "failed"}` : "never"}</dd>
            {d.conn?.config?.detail && <><dt className="text-faint">Result</dt><dd>{d.conn.config.detail}</dd></>}
            {d.conn?.last_error && !d.conn.last_test_ok && <><dt className="text-faint">Error</dt><dd className="text-bad">{d.conn.last_error}</dd></>}
            <dt className="text-faint">Last 7 days</dt><dd>{d.stats.in7} received · {d.stats.out7} sent · {d.stats.failed7} failed · {d.stats.skipped7} blocked by rules</dd>
          </dl>
        </Card>

        <Card>
          <CardHeader title="Mode" description="Test mode is the default. Production needs a server switch, a passing test and your confirmation." />
          <div className="flex flex-col gap-3 px-5 py-4 text-[13px]">
            <ul className="list-disc space-y-1 pl-5 text-muted">
              <li><strong className="text-ink">Test</strong>: only test recipients receive messages; automations never send.</li>
              <li><strong className="text-ink">Production</strong>: replies to any contact within consent and the 24-hour window; automations may send approved templates.</li>
            </ul>
            {d.s.production_approved_at && mode === "production" && <p className="text-[12.5px] text-faint">Approved {formatDateTime(d.s.production_approved_at)}</p>}
            {d.s.mode === "production" && !unlocked && <p className="text-[12.5px] text-warn">Production was chosen but the server lock is closed, so the app runs in test mode.</p>}
            {owner ? <ModeForm mode={mode} unlocked={unlocked} phrase={PRODUCTION_PHRASE} /> : <p className="text-[12.5px] text-faint">Only the Super Admin can change the mode.</p>}
          </div>
        </Card>

        <Card>
          <CardHeader title="Test recipients & account" />
          <div className="px-5 py-4">{owner ? <SettingsForm recipients={d.s.test_recipients} wabaId={d.s.waba_id} /> :
            <p className="text-[13px] text-muted">{d.s.test_recipients.length} test recipient(s) configured.</p>}</div>
        </Card>

        <Card>
          <CardHeader title="Send a test message" description="Goes to one of your own numbers through the real Cloud API." />
          <div className="px-5 py-4">
            {owner ? <TestMessageForm recipients={d.s.test_recipients} disabled={!configured} /> : <p className="text-[13px] text-muted">Only the Super Admin can send test messages.</p>}
            {d.tests.length > 0 && (
              <ul className="mt-4 divide-y divide-line border-t border-line text-[12.5px]">
                {d.tests.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0 truncate text-muted">{formatDateTime(m.created_at)} · +{m.to_addr?.slice(0, 4)}…{m.to_addr?.slice(-3)}{m.template ? ` · ${m.template}` : ""}{m.error ? ` · ${m.error}` : ""}</span>
                    <Badge tone={MSG_TONE[m.status] ?? "neutral"}>{m.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Webhook" description="Meta sends incoming messages and delivery statuses here. Every request's signature is checked before anything is read." />
          <div className="grid gap-4 px-5 py-4 text-[13px] lg:grid-cols-2">
            <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-2">
              <dt className="text-faint">Callback URL</dt>
              <dd className="flex flex-wrap items-center gap-2"><code className="break-all rounded bg-surface-2 px-1.5 py-0.5 text-[12px]">{callback}</code><CopyButton value={callback} /></dd>
              <dt className="text-faint">Verify token</dt><dd>{hasEnv("WHATSAPP_VERIFY_TOKEN") ? "set on the server (use the same value in Meta)" : <span className="text-warn">not set</span>}</dd>
              <dt className="text-faint">Signature secret</dt><dd>{hasEnv("META_APP_SECRET") ? "set" : <span className="text-warn">not set: webhook answers 503</span>}</dd>
              <dt className="text-faint">Subscribed field</dt><dd>messages</dd>
              <dt className="text-faint">Last event</dt><dd>{d.health.last_processed_at ? formatDateTime(d.health.last_processed_at) : "none yet"}</dd>
              <dt className="text-faint">Last 24 hours</dt><dd>{d.health.processed_24h} processed · {d.health.duplicates_24h} duplicates · {d.health.rejected_24h} rejected · {d.health.errors_24h} errors</dd>
            </dl>
            {owner && (
              <div>
                <p className="mb-2 text-[12.5px] font-medium text-muted">Recent deliveries (counts only, no message text)</p>
                {d.events.length ? (
                  <ul className="divide-y divide-line rounded-lg border border-line text-[12.5px]">
                    {d.events.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                        <span className="min-w-0 truncate text-muted">{formatDateTime(e.received_at)}{Object.keys(e.summary ?? {}).length ? ` · ${Object.entries(e.summary).filter(([, v]) => v).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ") || "nothing new"}` : ""}{e.error ? ` · ${e.error}` : ""}</span>
                        <Badge tone={OUTCOME_TONE[e.outcome] ?? "neutral"}>{e.outcome}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[12.5px] text-faint">No webhook deliveries yet.</p>}
              </div>
            )}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Message templates" description="Mirrored from WhatsApp Manager. Only APPROVED templates can start a conversation." actions={owner && <SyncTemplatesButton disabled={!configured} />} />
          {d.templates.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="text-left text-[12px] text-faint"><tr><th className="px-5 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Language</th><th className="px-3 py-2 font-medium">Category</th><th className="px-3 py-2 font-medium">Status</th><th className="px-5 py-2 font-medium">Body</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {d.templates.map((t) => (
                    <tr key={`${t.name}-${t.language}`}>
                      <td className="px-5 py-2 font-mono text-[12.5px]">{t.name}</td><td className="px-3 py-2">{t.language}</td><td className="px-3 py-2 text-muted">{t.category ?? ""}</td>
                      <td className="px-3 py-2"><Badge tone={t.status === "APPROVED" ? "good" : t.status === "REJECTED" ? "bad" : "warn"}>{t.status.toLowerCase()}</Badge></td>
                      <td className="max-w-md truncate px-5 py-2 text-muted">{t.body}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="px-5 py-4 text-[13px] text-muted">No templates synced yet. Meta gives every test account the approved <code>hello_world</code> template.</p>}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Diagnostics" description={todo ? `${todo} item${todo === 1 ? "" : "s"} to fix, top to bottom` : "Everything needed for test mode is in place"} />
          <ul className="divide-y divide-line text-[13px]">
            {checks.map((c) => (
              <li key={c.label} className="flex items-start gap-3 px-5 py-2.5">
                {c.ok ? <Check className="mt-0.5 size-4 shrink-0 text-good" aria-label="OK" /> : <X className="mt-0.5 size-4 shrink-0 text-warn" aria-label="To do" />}
                <div className="min-w-0"><p className={c.ok ? "text-muted" : "font-medium"}>{c.label}</p>{!c.ok && c.fix && <p className="text-[12.5px] text-muted">{c.fix}</p>}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
