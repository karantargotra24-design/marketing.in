"use client";
import { Plus } from "lucide-react";
import { ActionForm, Modal, SubmitButton } from "@/ui/forms";
import { Field } from "@/ui/kit";
import { reviewPostAction, savePostAction } from "./actions";

export type Post = { id: string; client_id: string; client_name: string; platform: string; format: string; title: string; caption: string | null; scheduled_for: Date | null; status: string; review_comment: string | null };
const PLATFORMS = [["instagram", "Instagram"], ["facebook", "Facebook"], ["linkedin", "LinkedIn"], ["youtube", "YouTube"], ["google_business", "Google Business"], ["x", "X"], ["whatsapp", "WhatsApp status/channel"]];
const toLocal = (d: Date | string | null) => (d ? new Date(new Date(d).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export function PostModal({ clients, post, defaultClient, defaultDate }: { clients: { id: string; name: string }[]; post?: Post; defaultClient?: string; defaultDate?: string }) {
  return (
    <Modal trigger={post ? "Edit" : <><Plus className="size-4" />New post</>} triggerVariant={post ? "ghost" : "primary"} triggerSize={post ? "sm" : "md"} wide title={post ? "Edit post" : "Plan a post"}>
      {() => (
        <ActionForm action={savePostAction} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={post?.id ?? ""} />
          <Field label="Client"><select name="clientId" defaultValue={post?.client_id ?? defaultClient ?? clients[0]?.id} className="input">{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Scheduled for"><input type="datetime-local" name="scheduled_for" defaultValue={post ? toLocal(post.scheduled_for) : defaultDate ? `${defaultDate}T11:00` : ""} className="input" /></Field>
          <Field label="Platform"><select name="platform" defaultValue={post?.platform ?? "instagram"} className="input">{PLATFORMS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Format"><select name="format" defaultValue={post?.format ?? "reel"} className="input">{["reel", "post", "carousel", "story", "video", "article"].map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
          <Field label="Title / hook" className="sm:col-span-2"><input name="title" required defaultValue={post?.title} maxLength={200} className="input" placeholder="December year-end offer on SUVs" /></Field>
          <Field label="Caption / script" className="sm:col-span-2"><textarea name="caption" rows={6} maxLength={5000} defaultValue={post?.caption ?? ""} className="input" /></Field>
          <div className="flex justify-end sm:col-span-2"><SubmitButton>Save</SubmitButton></div>
        </ActionForm>
      )}
    </Modal>
  );
}

export function ReviewForm({ id }: { id: string }) {
  return (
    <ActionForm action={reviewPostAction} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <textarea name="comment" rows={2} maxLength={1000} className="input" placeholder="Comments (required if you request changes)" />
      <div className="flex gap-2">
        <button name="decision" value="approved" className="h-9 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-surface">Approve</button>
        <button name="decision" value="changes_requested" className="h-9 rounded-lg border border-line-strong px-3.5 text-[13px]">Request changes</button>
      </div>
    </ActionForm>
  );
}
