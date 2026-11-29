"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireOwner } from "@/services/auth";
import { createLogin, setLoginActive } from "@/services/team";
import { fail, ok, type ActionState } from "@/lib/actionState";

export async function updateAgencyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const p = z.object({ brand_name: z.string().trim().min(1).max(120), report_footer: z.string().trim().max(300) }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  await asUser(u.userId, async (tx) => { await tx`update agency.agencies set brand_name = ${p.data.brand_name}, report_footer = ${p.data.report_footer || null} where id = ${u.agencyId}`; await audit(tx, u, "agency.update", "agency", u.agencyId); });
  revalidatePath("/", "layout");
  return ok("Saved");
}

export async function addMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const p = z.object({ email: z.string().trim().email("Valid email needed"), fullName: z.string().trim().min(1, "Name is required").max(120), password: z.string().min(10, "Temporary password: 10+ characters").max(200) }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  try { await createLogin(u, { ...p.data, role: "member" }); } catch (e) { return fail(e instanceof Error ? e.message : "Could not add member"); }
  revalidatePath("/settings");
  return ok("Team member added. Share the temporary password privately.");
}

export async function setActiveAction(fd: FormData) {
  const u = await requireOwner();
  await setLoginActive(u, z.string().uuid().parse(fd.get("id")), fd.get("active") === "1");
  revalidatePath("/settings");
}
