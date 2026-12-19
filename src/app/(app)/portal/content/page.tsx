import { redirect } from "next/navigation";
import { asUser } from "@/db/sql";
import { isStaff, requireUser } from "@/services/auth";
import { POST_LABELS, type PostStatus } from "@/services/contentFlow";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/ui/kit";
import { ReviewForm } from "../../content/ContentForms";
import { portalContext } from "@/services/entitlements";
import { FeatureLocked } from "@/ui/access";

export const metadata = { title: "Content approvals" };
export default async function PortalContent() {
  const u = await requireUser();
  if (isStaff(u)) redirect("/content");
  const ctx = await portalContext(u);
  if (ctx && !ctx.access.features.content) return <><PageHeader title="Content approvals" /><FeatureLocked feature="content" access={ctx.access} /></>;
  const posts = await asUser(u.userId, (tx) => tx<{ id: string; platform: string; format: string; title: string; caption: string | null; scheduled_for: Date | null; status: PostStatus; review_comment: string | null }[]>`
    select id, platform, format, title, caption, scheduled_for, status, review_comment from agency.content_posts
     where status in ('in_review','changes_requested','approved','published') order by (status = 'in_review') desc, scheduled_for nulls last limit 100`);
  return (
    <>
      <PageHeader title="Content approvals" description="Review posts your agency has planned. Nothing is posted without your approval." />
      {posts.length === 0 ? <Card><EmptyState title="Nothing to review right now" /></Card> : (
        <div className="flex flex-col gap-3">{posts.map((p) => (
          <Card key={p.id} className="p-5">
            <div className="flex flex-wrap items-center gap-2"><Badge tone={p.status === "in_review" ? "info" : p.status === "approved" ? "good" : p.status === "changes_requested" ? "warn" : "accent"}>{POST_LABELS[p.status]}</Badge>
              <span className="text-[12.5px] text-muted">{p.platform} {p.format} · {p.scheduled_for ? formatDateTime(p.scheduled_for) : "date to be fixed"}</span></div>
            <h2 className="mt-2 text-[15px] font-semibold">{p.title}</h2>
            {p.caption && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-surface-2 p-3 text-[13.5px]">{p.caption}</p>}
            {p.review_comment && <p className="mt-2 text-[12.5px] text-muted">Your comment: “{p.review_comment}”</p>}
            {p.status === "in_review" && (u.clientRole === "admin" ? <div className="mt-3"><ReviewForm id={p.id} /></div> : <p className="mt-2 text-[12.5px] text-muted">Waiting for your Client Admin to review.</p>)}
          </Card>))}</div>
      )}
    </>
  );
}
