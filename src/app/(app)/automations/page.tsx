import Link from "next/link";
import { Workflow } from "lucide-react";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { ACTION_LABELS, type Action } from "@/services/automationRules";
import { TEMPLATES } from "@/services/automationTemplates";
import { relativeTime } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageHeader } from "@/ui/kit";
import { createFromTemplateAction, toggleAutomationAction } from "./actions";

export const metadata = { title: "Automations" };

export default async function AutomationsPage() {
  const u = await requireStaff();
  const autos = await asUser(u.userId, (tx) => tx<{ id: string; name: string; trigger: string; enabled: boolean; run_count: number; last_run_at: Date | null; client: string | null; actions: Action[];
    fails: number }[]>`
    select a.id, a.name, a.trigger, a.enabled, a.run_count, a.last_run_at, c.name as client, a.actions,
      (select count(*) from agency.automation_runs r where r.automation_id = a.id and r.status in ('failed','partial') and r.created_at > now() - interval '7 days')::int as fails
      from agency.automations a left join agency.clients c on c.id = a.client_id order by a.created_at desc`);
  return (
    <>
      <PageHeader title="Automation Studio" description="Trigger → conditions → actions. Lead routing, follow-ups, WhatsApp, webhooks and AI steps, with a log of every run."
        actions={<><LinkButton href="/automations/runs">Run log</LinkButton><LinkButton href="/automations/new" variant="primary">New automation</LinkButton></>} />
      <Card className="mb-6 overflow-hidden">
        {autos.length === 0 ? <EmptyState icon={<Workflow className="size-5" />} title="No automations yet" description="Start from a template below or build your own." /> : (
          <table className="tbl"><thead><tr><th>Automation</th><th>Trigger</th><th>Steps</th><th className="text-right">Runs</th><th>Last run</th><th>Status</th></tr></thead>
            <tbody>{autos.map((a) => (
              <tr key={a.id}>
                <td><Link href={`/automations/${a.id}`} className="font-medium hover:underline">{a.name}</Link><div className="text-[12px] text-muted">{a.client ?? "All clients"}</div></td>
                <td><code className="text-[12px]">{a.trigger}</code></td>
                <td className="max-w-[260px] truncate text-[12.5px] text-muted">{a.actions.map((x) => ACTION_LABELS[x.type]).join(" → ")}</td>
                <td className="num text-right">{a.run_count}{a.fails > 0 && <Link href="/automations/runs?status=failed" className="ml-2"><Badge tone="bad">{a.fails} failed</Badge></Link>}</td>
                <td className="text-[12.5px] text-muted">{relativeTime(a.last_run_at)}</td>
                <td><form action={toggleAutomationAction}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="enabled" value={a.enabled ? "0" : "1"} />
                  <button aria-label={a.enabled ? "Disable" : "Enable"} className={`relative h-5 w-9 rounded-full transition-colors ${a.enabled ? "bg-good" : "bg-line-strong"}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${a.enabled ? "left-[18px]" : "left-0.5"}`} /></button></form></td>
              </tr>))}</tbody></table>
        )}
      </Card>
      <h2 className="mb-3 text-[14px] font-semibold">Templates</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TEMPLATES.map((t) => (
          <Card key={t.key} className="flex flex-col p-4">
            <p className="text-[14px] font-semibold">{t.name}</p>
            <p className="mt-1 flex-1 text-[12.5px] text-muted">{t.description}</p>
            <p className="mt-3 text-[12px] text-faint"><code>{t.trigger}</code> · {t.actions.length} step{t.actions.length > 1 ? "s" : ""}</p>
            <form action={createFromTemplateAction} className="mt-3"><input type="hidden" name="key" value={t.key} /><button className="h-8 rounded-lg border border-line-strong px-3 text-[13px] hover:bg-surface-2">Use template</button></form>
          </Card>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-faint">Templates are created disabled so you can review them first.</p>
    </>
  );
}
