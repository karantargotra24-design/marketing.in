import { asSystem } from "@/db/sql";
import { hasEnv } from "@/lib/env";
import { credentialFingerprint, PROVIDER_ENV } from "@/integrations/providerTests";
import { requireStaff } from "@/services/auth";
import { integrationCatalog } from "@/integrations/catalog";
import { SWITCHABLE, type ProviderId } from "@/integrations/state";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, LinkButton, Notice, PageHeader } from "@/ui/kit";
import { TestButton, TestWebhookForm } from "./TestButton";
import { setIntegrationEnabledAction } from "./actions";

export const metadata = { title: "Integrations" };

type Shown = "built_in" | "connected" | "not_verified" | "failed" | "credentials_required" | "disabled" | "planned";
const LABEL: Record<Shown, { t: string; tone: "good" | "info" | "warn" | "bad" | "neutral" }> = {
  built_in: { t: "Built in · working", tone: "good" },
  connected: { t: "Connected", tone: "good" },
  not_verified: { t: "Not verified · run a test", tone: "info" },
  failed: { t: "Connection failed", tone: "bad" },
  credentials_required: { t: "Credentials required", tone: "warn" },
  disabled: { t: "Disconnected", tone: "neutral" },
  planned: { t: "Planned", tone: "neutral" },
};
type Row = { provider: string; enabled: boolean; config: { fp?: string | null; detail?: string | null; warnings?: string[]; kind?: string } | null;
  last_tested_at: Date | null; last_test_ok: boolean | null; last_error: string | null; last_success_at: Date | null };

export default async function IntegrationsPage() {
  const u = await requireStaff();
  const owner = u.role === "owner";
  // Status rows hold no secrets (pass/fail, plain-language detail, timestamps), so every staff role sees the same truth.
  const rows = await asSystem((tx) => tx<Row[]>`
    select provider, enabled, config, last_tested_at, last_test_ok, last_error, last_success_at from agency.integrations where agency_id = ${u.agencyId}`).catch(() => [] as Row[]);
  const byId = new Map(rows.map((t) => [t.provider, t]));
  const list = integrationCatalog();
  const appUrl = process.env.APP_URL ?? "";
  const cats = [...new Set(list.map((i) => i.category))];
  const switchable = (id: string): id is ProviderId => (SWITCHABLE as readonly string[]).includes(id);
  const missing = (id: string) => PROVIDER_ENV[id]?.required.filter((n) => !hasEnv(n)) ?? [];
  const stale = (id: string) => { const fp = byId.get(id)?.config?.fp; return Boolean(fp && fp !== credentialFingerprint(id)); };

  const shown = (id: string, status: string): Shown => {
    const t = byId.get(id);
    if (status === "built_in" || status === "planned") return status;
    if (t && t.enabled === false) return "disabled";
    if (status === "not_configured" || status === "incomplete") return "credentials_required";
    if (!t?.last_tested_at || stale(id)) return "not_verified";
    return t.last_test_ok ? "connected" : "failed";
  };
  const counts = list.reduce<Record<string, number>>((m, i) => { const s = shown(i.id, i.status); m[s] = (m[s] ?? 0) + 1; return m; }, {});

  return (
    <>
      <PageHeader title="Integration Center" description="Every external tool is optional. The platform keeps working without them, with manual and CSV fallbacks where they exist. Secrets live only in server environment variables, never in the browser or database." />
      <div className="mb-5 flex flex-col gap-3">
        <Notice tone="info">An integration shows <strong>Connected</strong> only after a live, read-only test against the provider passed. Credentials alone are not a connection. {owner ? "You can test, disconnect and reconnect tools. Configured tools are also re-tested automatically once a day." : "Only the Super Admin can test, disconnect or reconnect tools."}</Notice>
        <div className="flex flex-wrap gap-2 text-[12.5px]">{(Object.keys(LABEL) as Shown[]).filter((k) => counts[k]).map((k) => <Badge key={k} tone={LABEL[k].tone}>{LABEL[k].t}: {counts[k]}</Badge>)}</div>
      </div>
      <div className="flex flex-col gap-6">
        {cats.map((cat) => (
          <section key={cat}>
            <h2 className="mb-2.5 text-[13px] font-semibold text-muted">{cat}</h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {list.filter((i) => i.category === cat).map((i) => {
                const t = byId.get(i.id);
                const st = shown(i.id, i.status);
                const l = LABEL[st];
                const enabled = t?.enabled !== false;
                return (
                  <Card key={i.id} className="flex flex-col p-4" data-integration={i.id} data-status={st}>
                    <div className="flex items-start justify-between gap-3"><p className="text-[14px] font-semibold">{i.name}</p><Badge tone={l.tone}>{l.t}</Badge></div>
                    <p className="mt-1.5 text-[13px] text-muted">{i.description}</p>
                    <dl className="mt-3 grid grid-cols-[130px_1fr] gap-y-1 text-[12.5px]">
                      <dt className="text-faint">Used by</dt><dd>{i.usedBy}</dd>
                      {i.envVars.length > 0 && <><dt className="text-faint">Server vars</dt><dd className="flex flex-wrap gap-1">{i.envVars.map((v) => <code key={v} className="rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{v}</code>)}</dd></>}
                      {st === "credentials_required" && missing(i.id).length > 0 && <><dt className="text-faint">Missing</dt><dd className="text-warn">{missing(i.id).join(", ")}</dd></>}
                      {i.webhook && <><dt className="text-faint">{i.id === "outbound_webhook" ? "Signature check URL" : "Webhook URL"}</dt><dd><code className="break-all rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{appUrl}{i.webhook}</code></dd></>}
                      <dt className="text-faint">Setup</dt><dd>{i.setup}{i.docs && <> <a href={i.docs} target="_blank" rel="noopener noreferrer" className="underline">Docs</a></>}</dd>
                      {(i.testable || t?.last_tested_at) && <><dt className="text-faint">Last successful test</dt><dd>{t?.last_success_at ? formatDateTime(t.last_success_at) : "Never"}</dd></>}
                      {t?.last_tested_at && <><dt className="text-faint">Last test</dt><dd className={t.last_test_ok ? "text-good" : "text-bad"}>
                        {t.last_test_ok ? `Passed${t.config?.detail ? `: ${t.config.detail}` : ""}` : `Failed: ${t.last_error ?? "unknown error"}`} · {formatDateTime(t.last_tested_at)}</dd></>}
                      {t?.last_test_ok && (t.config?.warnings?.length ?? 0) > 0 && <><dt className="text-faint">Still to do</dt><dd className="text-warn">{t.config!.warnings!.join("; ")}</dd></>}
                      {stale(i.id) && st !== "credentials_required" && st !== "disabled" && <><dt className="text-faint">Note</dt><dd className="text-warn">Credentials changed since the last test. Test again.</dd></>}
                      {st === "disabled" && <><dt className="text-faint">Note</dt><dd>Disconnected: nothing is sent, synced or called. Credentials stay on the server; remove them in hPanel to revoke fully.</dd></>}
                    </dl>
                    {i.steps && i.steps.length > 0 && (
                      <details className="mt-3 text-[12.5px]">
                        <summary className="cursor-pointer font-medium text-ink">Setup instructions</summary>
                        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">{i.steps.map((s, n) => <li key={n}>{s.replaceAll("{APP_URL}", appUrl)}</li>)}</ol>
                      </details>
                    )}
                    {owner && (i.testable || switchable(i.id)) && (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        {i.testable && <TestButton id={i.id} disabled={st === "credentials_required" || !enabled} />}
                        {switchable(i.id) && (
                          <form action={setIntegrationEnabledAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="enabled" value={enabled ? "0" : "1"} />
                            <button className="text-[12.5px] text-muted underline hover:text-ink">{enabled ? "Disconnect" : "Reconnect"}</button></form>
                        )}
                      </div>
                    )}
                    {i.id === "whatsapp" && <div className="mt-3"><LinkButton href="/integrations/whatsapp" size="sm" variant="secondary">Open WhatsApp settings</LinkButton></div>}
                    {owner && i.id === "outbound_webhook" && <div className="mt-3"><TestWebhookForm disabled={st === "credentials_required" || st === "disabled"} /></div>}
                  </Card>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
