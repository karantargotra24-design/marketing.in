import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { integrationCatalog } from "@/integrations/catalog";
import { SWITCHABLE, type ProviderId } from "@/integrations/state";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, Notice, PageHeader } from "@/ui/kit";
import { TestButton } from "./TestButton";
import { setIntegrationEnabledAction } from "./actions";

export const metadata = { title: "Integrations" };

type Shown = "built_in" | "connected" | "not_connected" | "test_failed" | "incomplete" | "credentials_required" | "disabled" | "planned";
const LABEL: Record<Shown, { t: string; tone: "good" | "info" | "warn" | "bad" | "neutral" }> = {
  built_in: { t: "Built in · working", tone: "good" },
  connected: { t: "Connected", tone: "good" },
  not_connected: { t: "Not connected · run a test", tone: "info" },
  test_failed: { t: "Test failed", tone: "bad" },
  incomplete: { t: "Configuration incomplete", tone: "warn" },
  credentials_required: { t: "Credentials required", tone: "warn" },
  disabled: { t: "Disabled", tone: "neutral" },
  planned: { t: "Planned", tone: "neutral" },
};

export default async function IntegrationsPage() {
  const u = await requireStaff();
  const owner = u.role === "owner";
  const rows = await asUser(u.userId, (tx) => tx<{ provider: string; enabled: boolean; last_tested_at: Date | null; last_test_ok: boolean | null; last_error: string | null; last_success_at: Date | null }[]>`
    select provider, enabled, last_tested_at, last_test_ok, last_error, last_success_at from agency.integrations`).catch(() => []);
  const byId = new Map(rows.map((t) => [t.provider, t]));
  const list = integrationCatalog();
  const appUrl = process.env.APP_URL ?? "";
  const cats = [...new Set(list.map((i) => i.category))];
  const switchable = (id: string): id is ProviderId => (SWITCHABLE as readonly string[]).includes(id);

  const shown = (id: string, status: string): Shown => {
    const t = byId.get(id);
    if (status === "built_in" || status === "planned") return status;
    if (t && t.enabled === false) return "disabled";
    if (status === "not_configured") return "credentials_required";
    if (status === "incomplete") return "incomplete";
    if (!t?.last_tested_at) return "not_connected";
    return t.last_test_ok ? "connected" : "test_failed";
  };
  const counts = list.reduce<Record<string, number>>((m, i) => { const s = shown(i.id, i.status); m[s] = (m[s] ?? 0) + 1; return m; }, {});

  return (
    <>
      <PageHeader title="Integration Center" description="Every external tool is optional. The platform keeps working without them, with manual and CSV fallbacks where they exist. Secrets live only in server environment variables, never in the browser or database." />
      <div className="mb-5 flex flex-col gap-3">
        <Notice tone="info">An integration shows <strong>Connected</strong> only after a live, read-only test against the provider passed. Credentials alone are not a connection. {owner ? "You can test and switch tools on or off." : "Only the Super Admin can test or switch tools."}</Notice>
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
                    <dl className="mt-3 grid grid-cols-[110px_1fr] gap-y-1 text-[12.5px]">
                      <dt className="text-faint">Used by</dt><dd>{i.usedBy}</dd>
                      {i.envVars.length > 0 && <><dt className="text-faint">Server vars</dt><dd className="flex flex-wrap gap-1">{i.envVars.map((v) => <code key={v} className="rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{v}</code>)}</dd></>}
                      {i.webhook && <><dt className="text-faint">Webhook</dt><dd><code className="break-all rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{appUrl}{i.webhook}</code></dd></>}
                      <dt className="text-faint">Setup</dt><dd>{i.setup}{i.docs && <> <a href={i.docs} target="_blank" rel="noopener noreferrer" className="underline">Docs</a></>}</dd>
                      {i.testable && <><dt className="text-faint">Last success</dt><dd>{t?.last_success_at ? formatDateTime(t.last_success_at) : "Never"}</dd></>}
                      {t?.last_tested_at && <><dt className="text-faint">Last test</dt><dd className={t.last_test_ok ? "text-good" : "text-bad"}>{t.last_test_ok ? "Passed" : `Failed: ${t.last_error ?? "unknown error"}`} · {formatDateTime(t.last_tested_at)}</dd></>}
                    </dl>
                    {owner && (i.testable || switchable(i.id)) && (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        {i.testable && <TestButton id={i.id} disabled={i.status === "not_configured" || i.status === "incomplete" || !enabled} />}
                        {switchable(i.id) && (
                          <form action={setIntegrationEnabledAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="enabled" value={enabled ? "0" : "1"} />
                            <button className="text-[12.5px] text-muted underline hover:text-ink">{enabled ? "Switch off" : "Switch on"}</button></form>
                        )}
                      </div>
                    )}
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
