"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { z } from "zod";
import { clientIp, LOGIN_PATH, portalForRole, requireUserAllowingPasswordChange, SESSION_COOKIE, startSession } from "@/services/auth";
import { changeOwnPassword, completePasswordReset, createFirstOwner, MIN_PASSWORD, requestPasswordReset, resetByEmailAvailable } from "@/services/accountSetup";
import { rateLimit } from "@/lib/rateLimit";
import { sha256 } from "@/lib/password";
import { fail, ok, type ActionState } from "@/lib/actionState";

const newPassword = z.string().min(MIN_PASSWORD, `Password: at least ${MIN_PASSWORD} characters`).max(200);

const setupSchema = z.object({
  setupToken: z.string().min(1, "Enter the setup key").max(200),
  agencyName: z.string().trim().min(2, "Agency name is required").max(120),
  fullName: z.string().trim().min(1, "Your name is required").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: newPassword, confirm: z.string(),
}).refine((v) => v.password === v.confirm, { message: "Passwords do not match", path: ["confirm"] });

/** One-time creation of the first Super Admin. Rate-limited; locked for good once an owner exists. */
export async function setupOwnerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!rateLimit(`setup:${await clientIp()}`, 5, 15 * 60_000).ok) return fail("Too many attempts. Try again in 15 minutes.");
  const p = setupSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const r = await createFirstOwner(p.data);
  if (!r.ok) return fail(r.error);
  await startSession(r.userId, "admin");
  redirect("/dashboard");
}

const changeSchema = z.object({ current: z.string().min(1, "Enter your current password"), next: newPassword, confirm: z.string() })
  .refine((v) => v.next === v.confirm, "Passwords do not match").refine((v) => v.next !== v.current, "Choose a different password");

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireUserAllowingPasswordChange();
  if (!rateLimit(`pwchange:${u.userId}`, 10, 15 * 60_000).ok) return fail("Too many attempts. Try again later.");
  const p = changeSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const err = await changeOwnPassword(u.userId, u.agencyId, p.data.current, p.data.next, sha256(token));
  if (err) return fail(err);
  if (fd.get("forced") === "1") redirect(u.role === "client" ? "/portal" : "/dashboard");
  return ok("Password changed. Other devices were signed out.");
}

export async function forgotPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!resetByEmailAvailable()) return fail("Email reset isn't available on this server. Ask your agency admin to reset your password.");
  const email = z.string().trim().email("Enter a valid email").safeParse(fd.get("email"));
  if (!email.success) return fail(email.error.issues[0].message);
  if (!rateLimit(`forgot:${await clientIp()}`, 5, 15 * 60_000).ok) return fail("Too many requests. Try again in 15 minutes.");
  await requestPasswordReset(email.data);
  return ok("If that email has an account, a reset link is on its way. It works once, for 30 minutes.");
}

const resetSchema = z.object({ token: z.string().min(10).max(200), next: newPassword, confirm: z.string() }).refine((v) => v.next === v.confirm, "Passwords do not match");

export async function resetPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!rateLimit(`reset:${await clientIp()}`, 10, 15 * 60_000).ok) return fail("Too many attempts. Try again later.");
  const p = resetSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const role = await completePasswordReset(p.data.token, p.data.next);
  if (!role) return fail("This reset link is invalid or has expired. Request a new one.");
  redirect(`${LOGIN_PATH[portalForRole(role)]}?reset=1`);
}
