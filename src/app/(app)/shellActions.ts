"use server";
import { revalidatePath } from "next/cache";
import { asUser } from "@/db/sql";
import { requireUser } from "@/services/auth";

export async function markAllNotificationsRead() {
  const u = await requireUser();
  await asUser(u.userId, (tx) => tx`update agency.notifications set read_at = now() where user_id = ${u.userId} and read_at is null`);
  revalidatePath("/", "layout");
}
