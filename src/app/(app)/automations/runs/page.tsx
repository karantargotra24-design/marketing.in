import Link from "next/link";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { formatDateTime } from "@/lib/format";
import { AutoSubmitSelect } from "@/ui/forms";
import { Badge, Card, EmptyState, PageHeader } from "@/ui/kit";

export const metadata = { title: "Automation runs" };
type Step = { action: string; status: string; detail: string };

export default async function RunsPage({ searchParams }: { searchParams: Promise<{ status?: string; automation?: string }> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const status = ["success", "partial", "failed", "skipped"].includes(sp.status ?? "") ? sp.status! : null;
  const auto = sp.automation && /^[0-9a-f-]{36}$/.test(sp.automation) ? sp.automation : null;
  const runs = await asUser(u.userId, (tx) => tx<{ id: string; name: string; automation_id: string; trigger: string; entity_id: string | null; status: string; steps: Step[]; error: string | null; duration_ms: number | null; created_at: Date }[]>`
    select r.id, a.name, r.automation_id, r.trigger, r.entity_id, r.status, r.steps, r.error, r.duration_ms, r.created_at
      from agency.automation_runs r join agency.automations a on a.id = r.automation_id
     where (${status}::text is null or r.status = ${status}) and (${auto}::uuid is null or r.automation_id = ${auto})
     order by r.created_at desc limit 200`);
  const tone = (s: string) => (s === "success" || s === "ok" ? "good" : s === "failed" ? "bad" : s === "partial" ? "warn" : "neutral") as "good" | "bad" | "warn" | "neutral";
  return (
    <>
      <PageHeader back={{ href: "/automations", label: "Automations" }} title="Execution log" description="Every automation run with a per-step result. Skipped = conditions didn't match." />
      <form className="mb-4 flex gap-2">{auto && <input type="hidden" name="automation" value={auto} />}
        <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Status" className="input h-9 w-44"><option value="">All results</option><option value="success">Success</option><option value="partial">Partial</option><option value="failed">Failed</option><option value="skipped">Skipped</option></AutoSubmitSelect>
      </form>
      <Card className="overflow-hidden">
        {runs.length === 0 ? <EmptyState title="No runs yet" description="Runs appear here when an enabled automation's trigger fires." /> : (
          <ul className="divide-y divide-line">{runs.map((r) => (
            <li key={r.id}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 text-[13px] hover:bg-surface-2">
                  <Badge tone={tone(r.status)}>{r.status}</Badge>
                  <span className="min-w-0 flex-1 truncate"><Link href={`/automations/${r.automation_id}`} className="font-medium hover:underline">{r.name}</Link> <span className="text-muted">· {r.trigger}</span></span>
                  {r.entity_id && r.trigger !== "task.overdue" && <Link href={`/leads/${r.entity_id}`} className="text-[12px] text-muted hover:underline">lead</Link>}
                  <span className="num text-[12px] text-faint">{r.duration_ms ?? 0} ms</span>
                  <span className="w-32 text-right text-[12px] text-muted">{formatDateTime(r.created_at)}</span>
                </summary>
                <div className="border-t border-line bg-surface-2/50 px-5 py-3 text-[12.5px]">
                  {r.error && <p className="mb-2 text-muted">{r.error}</p>}
                  {r.steps.length === 0 ? <p className="text-faint">No steps executed.</p> : (
                    <ol className="flex flex-col gap-1.5">{r.steps.map((s, i) => <li key={i} className="flex items-center gap-2"><span className="num w-4 text-faint">{i + 1}</span><Badge tone={tone(s.status)}>{s.status}</Badge><code>{s.action}</code><span className="text-muted">{s.detail}</span></li>)}</ol>
                  )}
                </div>
              </details>
            </li>))}</ul>
        )}
      </Card>
    </>
  );
}
