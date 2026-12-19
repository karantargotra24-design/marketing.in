import Link from "next/link";
import { CheckSquare } from "lucide-react";
import { asUser } from "@/db/sql";
import { listStaff, listTasks } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { formatDateTime } from "@/lib/format";
import { nowMs } from "@/lib/clock";
import { Badge, Card, EmptyState, PageHeader, Tabs, cx } from "@/ui/kit";
import { NewTaskModal } from "./NewTaskModal";
import { deleteTaskAction, toggleTaskAction } from "./actions";

export const metadata = { title: "Tasks" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await requireStaff();
  const { tab = "mine" } = await searchParams;
  const { tasks, staff } = await asUser(u.userId, async (tx) => ({
    tasks: await listTasks(tx, { status: tab === "done" ? "done" : "open", assigneeId: tab === "mine" ? u.userId : undefined, limit: 500 }),
    staff: await listStaff(tx),
  }));
  const now = nowMs();
  const groups = tab === "done" ? [["Completed", tasks]] as const : ([
    ["Overdue", tasks.filter((t) => t.due_at && new Date(t.due_at).getTime() < now)],
    ["Today & upcoming", tasks.filter((t) => t.due_at && new Date(t.due_at).getTime() >= now)],
    ["No due date", tasks.filter((t) => !t.due_at)],
  ] as const);
  const staffOpts = staff.filter((s) => s.active).map((s) => ({ id: s.id, name: s.full_name || s.email || "Team member" }));
  return (
    <>
      <PageHeader title="Tasks" description="Follow-ups and to-dos. Automations create tasks here too." actions={<NewTaskModal staff={staffOpts} me={u.userId} />} />
      <Tabs active={tab} items={[{ key: "mine", label: "Assigned to me", href: "/tasks" }, { key: "all", label: "All open", href: "/tasks?tab=all" }, { key: "done", label: "Completed", href: "/tasks?tab=done" }]} />
      {tasks.length === 0 ? <Card><EmptyState icon={<CheckSquare className="size-5" />} title="Nothing here" description="Tasks you create, or that automations create, show up here." /></Card> : (
        <div className="flex flex-col gap-5">
          {groups.filter(([, list]) => list.length).map(([label, list]) => (
            <Card key={label} className="overflow-hidden">
              <div className="border-b border-line px-5 py-2.5 text-[13px] font-semibold">{label} <span className="num ml-1 font-normal text-faint">{list.length}</span></div>
              <ul className="divide-y divide-line">
                {list.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-5 py-3 text-[13.5px]">
                    <form action={toggleTaskAction}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="done" value={t.status === "done" ? "0" : "1"} />
                      <button aria-label={t.status === "done" ? "Mark open" : "Mark done"} className={cx("grid size-[18px] place-items-center rounded-md border", t.status === "done" ? "border-ink bg-ink text-surface" : "border-line-strong hover:border-ink")}>{t.status === "done" && "✓"}</button>
                    </form>
                    <div className="min-w-0 flex-1">
                      <p className={cx("truncate", t.status === "done" && "text-faint line-through")}>{t.lead_id ? <Link href={`/leads/${t.lead_id}`} className="hover:underline">{t.title}</Link> : t.title}</p>
                      <p className="text-[12px] text-muted">{[t.client_name, t.assignee_name ?? "Unassigned"].filter(Boolean).join(" · ")}</p>
                    </div>
                    {t.priority === "high" && <Badge tone="bad">High</Badge>}
                    <span className={cx("shrink-0 text-[12.5px]", t.due_at && new Date(t.due_at).getTime() < now && t.status === "open" ? "text-bad" : "text-muted")}>{t.due_at ? formatDateTime(t.due_at) : ""}</span>
                    <form action={deleteTaskAction}><input type="hidden" name="id" value={t.id} /><button aria-label="Delete task" className="rounded px-1.5 text-faint hover:text-bad">×</button></form>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
