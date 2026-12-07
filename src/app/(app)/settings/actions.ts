"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cookies } from "next/headers";
import { asSystem, asUser } from "@/db/sql";
import { sha256 } from "@/lib/password";
import { audit } from "@/db/audit";
import { LOGIN_PATH, logoutEverywhere, portalForRole, requireAdmin, requireOwner, requireUser, SESSION_COOKIE } from "@/services/auth";
import { rateLimit } from "@/lib/rateLimit";
import { log } from "@/lib/log";
import { saveBackup } from "@/services/backupStore";
import { changeOwnPassword } from "@/services/accountSetup";
import { createLogin, resetLoginPassword, setLoginActive, setStaffRole } from "@/services/team";
import { fail, ok, type ActionState } from "@/lib/actionState";

export async function updateAgencyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireAdmin();
  const p = z.object({ brand_name: z.string().trim().min(1).max(120), report_footer: z.string().trim().max(300) }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  await asUser(u.userId, async (tx) => { await tx`update agency.agencies set brand_name = ${p.data.brand_name}, report_footer = ${p.data.report_footer || null} where id = ${u.agencyId}`; await audit(tx, u, "agency.update", "agency", u.agencyId); });
  revalidatePath("/", "layout");
  return ok("Saved");
}

const tempPassword = z.string().min(12, "Temporary password: 12+ characters").max(200);

export async function addMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireAdmin();
  const p = z.object({ email: z.string().trim().email("Valid email needed"), fullName: z.string().trim().min(1, "Name is required").max(120), password: tempPassword,
    role: z.enum(["admin", "member"]).default("member") }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  try { await createLogin(u, p.data); } catch (e) { return fail(e instanceof Error ? e.message : "Could not add member"); }
  revalidatePath("/settings");
  return ok("Login added. Share the temporary password privately: they must replace it at first sign-in.");
}

export async function setActiveAction(fd: FormData) {
  const u = await requireAdmin();
  await setLoginActive(u, z.string().uuid().parse(fd.get("id")), fd.get("active") === "1");
  revalidatePath("/settings");
}

export async function resetUserPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireAdmin();
  const p = z.object({ id: z.string().uuid(), password: tempPassword }).safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  try { await resetLoginPassword(u, p.data.id, p.data.password); } catch (e) { return fail(e instanceof Error ? e.message : "Not allowed"); }
  revalidatePath("/settings");
  return ok("Temporary password set. They were signed out and must choose a new password at next sign-in.");
}

export async function setRoleAction(fd: FormData) {
  const u = await requireAdmin();
  await setStaffRole(u, z.string().uuid().parse(fd.get("id")), z.enum(["admin", "member"]).parse(fd.get("role")));
  revalidatePath("/settings");
}

// ---------- account security ----------

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUser();
  const p = z.object({ current: z.string().min(1), next: z.string().min(12, "New password: at least 12 characters").max(200), confirm: z.string() })
    .refine((v) => v.next === v.confirm, "Passwords do not match").refine((v) => v.next !== v.current, "Choose a different password").safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const res = await changeOwnPassword(u.userId, u.agencyId, p.data.current, p.data.next, sha256(token));
  return res ? fail(res) : ok("Password changed. Other devices were signed out.");
}

export async function signOutOtherSessionsAction() {
  const u = await requireUser();
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  await asSystem((tx) => tx`delete from agency.sessions where user_id = ${u.userId} and token_hash <> ${sha256(token)}`);
  revalidatePath("/settings");
}

export async function signOutEverywhereAction() {
  const u = await requireUser();
  await logoutEverywhere(u.userId);
  redirect(LOGIN_PATH[portalForRole(u.role)]);
}

/** Owner: take an automatic-style backup now (stored on the hosting disk, listed under System). */
export async function backupNowAction(): Promise<ActionState> {
  const u = await requireOwner();
  if (!rateLimit(`backup-now:${u.userId}`, 3, 60 * 60_000).ok) return fail("Three backups an hour at most. Try again later.");
  try {
    const r = await saveBackup(u.agencyId);
    await asUser(u.userId, (tx) => audit(tx, u, "backup.stored", "agency", u.agencyId, { file: r.name, bytes: r.bytes }));
    await asSystem((tx) => tx`insert into agency.job_runs (job, status, detail) values ('backup.manual', 'success', ${tx.json({ bytes: r.bytes, agency: u.agencyId } as never)})`);
    revalidatePath("/settings");
    return ok(`Backup saved on the server (${Math.max(1, Math.round(r.bytes / 1024))} KB).`);
  } catch (e) {
    await log.error("backup.now", e, { agencyId: u.agencyId });
    return fail(`Backup failed: ${e instanceof Error ? e.message : "error"}`);
  }
}
