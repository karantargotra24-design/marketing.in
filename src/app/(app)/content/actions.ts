"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asSystem, asUser } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import { audit } from "@/db/audit";
import { isStaff, requireStaff, requireUser } from "@/services/auth";
import { canMovePost, POST_STATUSES, type PostStatus } from "@/services/contentFlow";
import { fail, ok, type ActionState } from "@/lib/actionState";
import { parseIstInput } from "@/lib/format";

const schema = z.object({
  id: z.string().uuid().or(z.literal("")).optional().transform((v) => v || null),
  clientId: z.string().uuid("Choose a client"),
  platform: z.enum(["instagram", "facebook", "linkedin", "youtube", "google_business", "x", "whatsapp"]),
  format: z.enum(["post", "reel", "carousel", "story", "video", "article"]),
  title: z.string().trim().min(1, "Title is required").max(200), caption: z.string().max(5000),
  scheduled_for: z.string().optional().transform((v) => parseIstInput(v)),
});

export async function savePostAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = schema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const v = p.data;
  await asUser(u.userId, async (tx) => {
    const row = { client_id: v.clientId, platform: v.platform, format: v.format, title: v.title, caption: v.caption || null, scheduled_for: v.scheduled_for };
    if (v.id) await tx`update agency.content_posts set ${tx(row)} where id = ${v.id}`;
    else { const [r] = await tx<{ id: string }[]>`insert into agency.content_posts ${tx({ ...row, agency_id: u.agencyId, created_by: u.userId, status: "draft" })} returning id`; await audit(tx, u, "post.create", "content_post", r.id); }
  });
  revalidatePath("/content");
  return ok("Saved");
}

export async function movePostAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const to = z.enum(POST_STATUSES).parse(fd.get("to"));
  await asUser(u.userId, async (tx) => {
    const [p] = await tx<{ status: PostStatus }[]>`select status from agency.content_posts where id = ${id}`;
    if (!p || !canMovePost(p.status, to)) throw new Error("That status change is not allowed");
    await tx`update agency.content_posts set status = ${to} where id = ${id}`;
    await audit(tx, u, "post.status", "content_post", id, { from: p.status, to });
  });
  revalidatePath("/content"); revalidatePath("/portal/content");
}

export async function deletePostAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  await asUser(u.userId, (tx) => tx`delete from agency.content_posts where id = ${id}`);
  revalidatePath("/content");
}

/** Client portal (or staff) decision on a post in review. Enforced in SQL by agency.client_review_post. */
export async function reviewPostAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser();
  const id = z.string().uuid().parse(fd.get("id"));
  const decision = z.enum(["approved", "changes_requested"]).parse(fd.get("decision"));
  const comment = String(fd.get("comment") ?? "").slice(0, 1000);
  if (decision === "changes_requested" && !comment.trim()) return fail("Tell the team what to change");
  if (!isStaff(u)) { // clients: approvals must be in their plan (enforced here, not just hidden in the portal)
    const blocked = await asSystem(async (tx) => {
      const [p] = await tx<{ client_id: string }[]>`select client_id from agency.content_posts where id = ${id}`;
      return p && u.clientIds.includes(p.client_id) ? featureBlock(tx, p.client_id, "content") : "This post is no longer waiting for review";
    });
    if (blocked) return fail(blocked);
  }
  try { await asUser(u.userId, (tx) => tx`select agency.client_review_post(${id}, ${decision}, ${comment})`); }
  catch { return fail("This post is no longer waiting for review"); }
  revalidatePath("/portal/content"); revalidatePath("/content");
  return ok(decision === "approved" ? "Approved. Thank you!" : "Sent back with your comments");
}
