import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { asSystem } from "@/db/sql";
import { readServerEnv } from "@/lib/env";
import { DUMMY_HASH, newToken, sha256, verifyPassword } from "@/lib/password";

export const SESSION_COOKIE = "sm_sid";
const SESSION_DAYS = 14;

export type Role = "owner" | "member" | "client";
export type SessionUser = {
  userId: string; agencyId: string; agencyName: string; role: Role;
  fullName: string; email: string; clientIds: string[];
};

export const isStaff = (u: SessionUser) => u.role === "owner" || u.role === "member";

export async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

/** Checks email + password and starts a session. Same error for unknown email and wrong password. */
export async function login(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const env = readServerEnv();
  if (!env.ok) return { ok: false, error: `Server not configured: ${env.missing.join(", ")}` };
  const row = await asSystem(async (tx) => {
    const [r] = await tx<{ user_id: string; password_hash: string; active: boolean }[]>`
      select c.user_id, c.password_hash, p.active
        from auth.users u join agency.credentials c on c.user_id = u.id join agency.profiles p on p.id = u.id
       where lower(u.email) = ${email.toLowerCase()} limit 1`;
    return r;
  });
  const valid = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !valid || !row.active) return { ok: false, error: "Wrong email or password" };

  const token = newToken();
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  await asSystem(async (tx) => {
    await tx`delete from agency.sessions where user_id = ${row.user_id} and expires_at < now()`;
    await tx`insert into agency.sessions (token_hash, user_id, expires_at, user_agent)
             values (${sha256(token)}, ${row.user_id}, now() + ${SESSION_DAYS + " days"}::interval, ${ua})`;
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: env.env.secureCookies, path: "/", maxAge: SESSION_DAYS * 86400,
  });
  return { ok: true };
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await asSystem((tx) => tx`delete from agency.sessions where token_hash = ${sha256(token)}`);
  jar.delete(SESSION_COOKIE);
}

/** The signed-in user for this request, or null. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (!readServerEnv().ok) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return asSystem(async (tx) => {
    const [r] = await tx<{ id: string; agency_id: string; agency_name: string; role: Role; full_name: string; email: string; active: boolean }[]>`
      select p.id, p.agency_id, coalesce(a.brand_name, a.name) as agency_name, p.role, p.full_name, coalesce(p.email, u.email) as email, p.active
        from agency.sessions s
        join agency.profiles p on p.id = s.user_id
        join agency.agencies a on a.id = p.agency_id
        join auth.users u on u.id = p.id
       where s.token_hash = ${sha256(token)} and s.expires_at > now()`;
    if (!r || !r.active) return null;
    const clients = await tx<{ client_id: string }[]>`select client_id from agency.client_users where user_id = ${r.id}`;
    return {
      userId: r.id, agencyId: r.agency_id, agencyName: r.agency_name, role: r.role,
      fullName: r.full_name, email: r.email, clientIds: clients.map((c) => c.client_id),
    };
  });
});

export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireStaff(): Promise<SessionUser> {
  const u = await requireUser();
  if (!isStaff(u)) redirect("/portal");
  return u;
}

export async function requireOwner(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== "owner") redirect("/dashboard?error=Only+the+agency+owner+can+do+that");
  return u;
}
