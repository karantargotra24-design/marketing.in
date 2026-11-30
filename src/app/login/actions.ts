"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIp, getSessionUser, login, logout, LOGIN_PATH, portalForRole, type Portal } from "@/services/auth";
import { rateLimit, resetRateLimit } from "@/lib/rateLimit";
import { fail, type ActionState } from "@/lib/actionState";

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  next: z.string().optional(),
});

/** Only same-site paths that belong to the portal the user signed in through. */
function safeNext(next: string | undefined, portal: Portal) {
  if (!next || !/^\/[a-z]/.test(next) || next.startsWith("//")) return null;
  const isPortalPath = next === "/portal" || next.startsWith("/portal/");
  return (portal === "client") === isPortalPath ? next : null;
}

async function signInTo(portal: Portal, fd: FormData): Promise<ActionState> {
  const p = schema.safeParse({ email: fd.get("email"), password: fd.get("password"), next: fd.get("next") || undefined });
  if (!p.success) return fail(p.error.issues[0].message);
  const key = `login:${await clientIp()}:${p.data.email}`, emailKey = `login-email:${p.data.email}`;
  const rl = rateLimit(key, 8, 10 * 60_000); // 8 attempts per 10 min per IP + email
  const rlEmail = rateLimit(emailKey, 20, 15 * 60_000); // 20 per 15 min per email from ANY address (IP rotation cannot bypass it)
  if (!rl.ok || !rlEmail.ok) return fail(`Too many attempts. Try again in ${Math.ceil(Math.max(rl.retryAfterSec, rlEmail.retryAfterSec) / 60)} min.`);
  const r = await login(p.data.email, p.data.password, portal);
  if (!r.ok) return fail(r.error);
  resetRateLimit(key); resetRateLimit(emailKey);
  if (r.mustChangePassword) redirect("/change-password");
  redirect(safeNext(p.data.next, portal) ?? (portal === "client" ? "/portal" : "/dashboard"));
}

export async function signInAdmin(_: ActionState, fd: FormData): Promise<ActionState> {
  return signInTo("admin", fd);
}

export async function signInClient(_: ActionState, fd: FormData): Promise<ActionState> {
  return signInTo("client", fd);
}

export async function signOut() {
  const u = await getSessionUser();
  await logout();
  redirect(u ? LOGIN_PATH[portalForRole(u.role)] : "/login");
}
