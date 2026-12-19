import Link from "next/link";
import { asUser } from "@/db/sql";
import { listClients } from "@/db/crm";
import { requireStaff } from "@/services/auth";
import { nextPostStatuses, POST_LABELS, type PostStatus } from "@/services/contentFlow";
import { AutoSubmitSelect } from "@/ui/forms";
import { Badge, Card, CardHeader, EmptyState, PageHeader, cx } from "@/ui/kit";
import { PostModal, type Post } from "./ContentForms";
import { deletePostAction, movePostAction } from "./actions";

export const metadata = { title: "Content calendar" };
const TONE: Record<string, "neutral" | "info" | "warn" | "good" | "accent" | "bad"> = { idea: "neutral", draft: "neutral", in_review: "info", changes_requested: "warn", approved: "good", published: "accent" };

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ client?: string; month?: string }> }) {
  const u = await requireStaff();
  const sp = await searchParams;
  const clientId = sp.client && /^[0-9a-f-]{36}$/.test(sp.client) ? sp.client : null;
  const now = new Date();
  const [y, m] = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month!.split("-").map(Number) : [now.getFullYear(), now.getMonth() + 1];
  const first = new Date(Date.UTC(y, m - 1, 1)), next = new Date(Date.UTC(y, m, 1));
  const d = await asUser(u.userId, async (tx) => ({
    clients: await listClients(tx),
    posts: await tx<Post[]>`select p.id, p.client_id, c.name as client_name, p.platform, p.format, p.title, p.caption, p.scheduled_for, p.status, p.review_comment
      from agency.content_posts p join agency.clients c on c.id = p.client_id
      where (${clientId}::uuid is null or p.client_id = ${clientId}) and ((p.scheduled_for >= ${first} and p.scheduled_for < ${next}) or p.scheduled_for is null)
      order by p.scheduled_for nulls first`,
  }));
  const clientOpts = d.clients.map((c) => ({ id: c.id, name: c.name }));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((lead + daysIn) / 7) * 7 }, (_, i) => i - lead + 1);
  const ist = (dt: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(dt);
  const byDay = new Map<string, Post[]>();
  for (const p of d.posts) if (p.scheduled_for) { const k = ist(new Date(p.scheduled_for)); byDay.set(k, [...(byDay.get(k) ?? []), p]); }
  const unscheduled = d.posts.filter((p) => !p.scheduled_for);
  const mk = (dy: number, dm: number) => { const dt = new Date(Date.UTC(dy, dm - 1, 1)); return `/content?${new URLSearchParams({ ...(clientId ? { client: clientId } : {}), month: `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}` })}`; };
  const todayKey = ist(now);
  const inReview = d.posts.filter((p) => p.status === "in_review").length;

  return (
    <>
      <PageHeader title="Content calendar" description="Plan posts per client, send them for client approval in the portal, then mark them posted." actions={clientOpts.length ? <PostModal clients={clientOpts} defaultClient={clientId ?? undefined} /> : undefined} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <form action="/content" className="flex gap-2"><input type="hidden" name="month" value={`${y}-${String(m).padStart(2, "0")}`} />
          <AutoSubmitSelect name="client" defaultValue={clientId ?? ""} aria-label="Client" className="input h-9 w-52"><option value="">All clients</option>{clientOpts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</AutoSubmitSelect></form>
        <div className="ml-auto flex items-center gap-1">
          <Link href={mk(y, m - 1)} className="rounded-lg px-2.5 py-1.5 text-[13px] text-muted hover:bg-surface-2">←</Link>
          <span className="min-w-[130px] text-center font-display text-[15px] font-bold">{new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}</span>
          <Link href={mk(y, m + 1)} className="rounded-lg px-2.5 py-1.5 text-[13px] text-muted hover:bg-surface-2">→</Link>
        </div>
        {inReview > 0 && <Badge tone="info">{inReview} waiting for client approval</Badge>}
      </div>
      <Card className="overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line text-[12px] text-muted">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => <div key={w} className="px-2.5 py-2">{w}</div>)}</div>
        <div className="grid grid-cols-7">
          {cells.map((day, i) => {
            const key = day >= 1 && day <= daysIn ? `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
            const posts = key ? byDay.get(key) ?? [] : [];
            return (
              <div key={i} className={cx("min-h-[112px] border-b border-r border-line p-1.5 [&:nth-child(7n)]:border-r-0", !key && "bg-surface-2/50")}>
                {key && <p className={cx("mb-1 px-1 text-[12px]", key === todayKey ? "font-bold text-accent" : "text-faint")}>{day}</p>}
                <ul className="flex flex-col gap-1">{posts.map((p) => (
                  <li key={p.id} title={`${p.title} · ${POST_LABELS[p.status as PostStatus]}`} className={cx("truncate rounded-md border-l-2 bg-surface-2 px-1.5 py-1 text-[11.5px]",
                    p.status === "approved" ? "border-good" : p.status === "published" ? "border-accent" : p.status === "in_review" ? "border-info" : p.status === "changes_requested" ? "border-warn" : "border-line-strong")}>
                    {p.title}</li>))}</ul>
              </div>
            );
          })}
        </div>
      </Card>
      <Card className="mt-4">
        <CardHeader title="Posts this month" description={`${d.posts.length} incl. ${unscheduled.length} unscheduled`} />
        {d.posts.length === 0 ? <EmptyState title="Nothing planned" description="Plan a post, or ask the Content Creator agent in AI Center for ideas." /> : (
          <ul className="divide-y divide-line">{d.posts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-[13px]">
              <Badge tone={TONE[p.status]}>{POST_LABELS[p.status as PostStatus]}</Badge>
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{p.title}</p>
                <p className="text-[12px] text-muted">{p.client_name} · {p.platform} {p.format} · {p.scheduled_for ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(p.scheduled_for)) : "unscheduled"}</p>
                {p.review_comment && <p className="mt-1 text-[12px] text-warn">Client: “{p.review_comment}”</p>}</div>
              <div className="flex flex-wrap items-center gap-1">
                {nextPostStatuses(p.status as PostStatus).map((to) => (
                  <form key={to} action={movePostAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="to" value={to} />
                    <button className="h-8 rounded-lg border border-line px-2.5 text-[12.5px] hover:bg-surface-2">{to === "in_review" ? "Send for approval" : to === "published" ? "Mark posted" : `→ ${POST_LABELS[to]}`}</button></form>))}
                <PostModal clients={clientOpts} post={p} />
                <form action={deletePostAction}><input type="hidden" name="id" value={p.id} /><button aria-label="Delete post" className="rounded px-1.5 text-faint hover:text-bad">×</button></form>
              </div>
            </li>))}</ul>
        )}
      </Card>
    </>
  );
}
