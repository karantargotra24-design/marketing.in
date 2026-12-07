"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";

export async function toggleTaskAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const done = fd.get("done") === "1";
  await asUser(u.userId, (tx) => tx`update agency.tasks set status = ${done ? "done" : "open"}, completed_at = ${done ? new Date() : null} where id = ${id}`);
  revalidatePath("/tasks"); revalidatePath("/dashboard");
}
export async function deleteTaskAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  await asUser(u.userId, (tx) => tx`delete from agency.tasks where id = ${id}`);
  revalidatePath("/tasks");
}
