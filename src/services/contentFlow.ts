/** Content approval flow. "published" means a person posted it manually; the app never posts by itself. */
export const POST_STATUSES = ["idea", "draft", "in_review", "changes_requested", "approved", "published"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];
export const POST_LABELS: Record<PostStatus, string> = { idea: "Idea", draft: "Draft", in_review: "In client review", changes_requested: "Changes requested", approved: "Approved", published: "Posted" };
const NEXT: Record<PostStatus, PostStatus[]> = {
  idea: ["draft"], draft: ["in_review", "idea"], in_review: ["approved", "changes_requested", "draft"],
  changes_requested: ["draft", "in_review"], approved: ["published", "draft"], published: ["approved"],
};
export const nextPostStatuses = (s: PostStatus) => NEXT[s];
export const canMovePost = (from: PostStatus, to: PostStatus) => NEXT[from].includes(to);
