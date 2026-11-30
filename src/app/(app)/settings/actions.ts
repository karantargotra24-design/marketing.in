"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cookies } from "next/headers";
import { asSystem, asUser } from "@/db/sql";
import { hashPassword, sha256, verifyPassword } from "@/lib/password";
import { audit } from "@/db/audit";
import { requireOwner, requireUser, SESSION_COOKIE } from "@/services/auth";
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

// ---------- account security ----------

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser();
  const p = z.object({ current: z.string().min(1), next: z.string().min(12, "New password: at least 12 characters").max(200), confirm: z.string() })
    .refine((v) => v.next === v.confirm, "Passwords do not match").refine((v) => v.next !== v.current, "Choose a different password").safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const res = await asSystem(async (tx) => {
    const [c] = await tx<{ password_hash: string }[]>`select password_hash from agency.credentials where user_id = ${u.userId}`;
    if (!c || !verifyPassword(p.data.current, c.password_hash)) return "Current password is wrong";
    await tx`update agency.credentials set password_hash = ${hashPassword(p.data.next)}, updated_at = now() where user_id = ${u.userId}`;
    await tx`delete from agency.sessions where user_id = ${u.userId} and token_hash <> ${sha256(token)}`; // sign out other devices
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id) values (${u.agencyId}, 'user', ${u.userId}, 'auth.password_change', 'profile', ${u.userId})`;
    return null;
  });
  return res ? fail(res) : ok("Password changed. Other devices were signed out.");
}

export async function signOutOtherSessionsAction() {
  const u = await requireUser();
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  await asSystem((tx) => tx`delete from agency.sessions where user_id = ${u.userId} and token_hash <> ${sha256(token)}`);
  revalidatePath("/settings");
}
