"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { clientIp, login, logout } from "@/services/auth";
import { rateLimit, resetRateLimit } from "@/lib/rateLimit";
import { fail, type ActionState } from "@/lib/actionState";

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  next: z.string().optional(),
});

export async function signIn(_: ActionState, fd: FormData): Promise<ActionState> {
  const p = schema.safeParse({ email: fd.get("email"), password: fd.get("password"), next: fd.get("next") ?? undefined });
  if (!p.success) return fail(p.error.issues[0].message);
  const key = `login:${await clientIp()}:${p.data.email}`;
  const rl = rateLimit(key, 8, 10 * 60_000); // 8 failed attempts per 10 min per IP + email
  if (!rl.ok) return fail(`Too many attempts. Try again in ${Math.ceil(rl.retryAfterSec / 60)} min.`);
  const r = await login(p.data.email, p.data.password);
  if (!r.ok) return fail(r.error);
  resetRateLimit(key);
  const next = p.data.next && /^\/[a-z]/.test(p.data.next) && !p.data.next.startsWith("//") ? p.data.next : "/";
  redirect(next);
}

export async function signOut() {
  await logout();
  redirect("/login");
}
