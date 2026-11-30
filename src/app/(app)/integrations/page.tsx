import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { integrationCatalog, type IntegrationStatus } from "@/integrations/catalog";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, Notice, PageHeader } from "@/ui/kit";
import { TestButton } from "./TestButton";

export const metadata = { title: "Integrations" };
const LABEL: Record<IntegrationStatus | "connected", { t: string; tone: "good" | "info" | "warn" | "neutral" }> = {
  built_in: { t: "Built in · working", tone: "good" }, connected: { t: "Connected · test passed", tone: "good" },
  configured: { t: "Credentials set · not tested", tone: "info" }, not_configured: { t: "Requires API credentials", tone: "warn" }, planned: { t: "Planned", tone: "neutral" },
};

export default async function IntegrationsPage() {
  const u = await requireStaff();
  const tests = await asUser(u.userId, (tx) => tx<{ provider: string; last_tested_at: Date; last_test_ok: boolean; last_error: string | null }[]>`
    select provider, last_tested_at, last_test_ok, last_error from agency.integrations`);
  const byId = new Map(tests.map((t) => [t.provider, t]));
  const list = integrationCatalog();
  const appUrl = process.env.APP_URL ?? "";
  const cats = [...new Set(list.map((i) => i.category))];
  return (
    <>
      <PageHeader title="Integration Center" description="What is actually connected, what needs credentials, and exactly which server settings to add. Secrets live only in server environment variables, never in the browser or database." />
      <div className="mb-5"><Notice tone="info">Status is honest by design: an integration shows <strong>Connected</strong> only after a live test against the provider&apos;s API passed. Owners can run tests.</Notice></div>
      <div className="flex flex-col gap-6">
        {cats.map((cat) => (
          <section key={cat}>
            <h2 className="mb-2.5 text-[13px] font-semibold text-muted">{cat}</h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {list.filter((i) => i.category === cat).map((i) => {
                const t = byId.get(i.id);
                const st = i.status === "configured" && t?.last_test_ok ? "connected" : i.status;
                const l = LABEL[st];
                return (
                  <Card key={i.id} className="flex flex-col p-4">
                    <div className="flex items-start justify-between gap-3"><p className="text-[14px] font-semibold">{i.name}</p><Badge tone={l.tone}>{l.t}</Badge></div>
                    <p className="mt-1.5 text-[13px] text-muted">{i.description}</p>
                    <dl className="mt-3 grid grid-cols-[90px_1fr] gap-y-1 text-[12.5px]">
                      <dt className="text-faint">Used by</dt><dd>{i.usedBy}</dd>
                      {i.envVars.length > 0 && <><dt className="text-faint">Server vars</dt><dd className="flex flex-wrap gap-1">{i.envVars.map((v) => <code key={v} className="rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{v}</code>)}</dd></>}
                      {i.webhook && <><dt className="text-faint">Webhook</dt><dd><code className="break-all rounded bg-surface-2 px-1.5 py-0.5 text-[11.5px]">{appUrl}{i.webhook}</code></dd></>}
                      <dt className="text-faint">Setup</dt><dd>{i.setup}{i.docs && <> <a href={i.docs} target="_blank" rel="noopener noreferrer" className="underline">Docs</a></>}</dd>
                      {t && <><dt className="text-faint">Last test</dt><dd className={t.last_test_ok ? "text-good" : "text-bad"}>{t.last_test_ok ? "Passed" : `Failed: ${t.last_error}`} · {formatDateTime(t.last_tested_at)}</dd></>}
                    </dl>
                    {i.testable && u.role === "owner" && <div className="mt-3"><TestButton id={i.id} disabled={i.status === "not_configured"} /></div>}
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
