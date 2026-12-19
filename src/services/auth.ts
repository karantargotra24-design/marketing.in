import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { asSystem, db, OID } from "@/db/sql";
import { readServerEnv } from "@/lib/env";
import { DUMMY_HASH, newToken, sha256, verifyPassword } from "@/lib/password";

export const SESSION_COOKIE = "sm_sid";
const SESSION_DAYS = 14;

/** owner = Super Admin, admin = Agency Admin, member = Agency Team Member, client = client portal login. */
export type Role = "owner" | "admin" | "member" | "client";
/** For client logins: admin = Client Admin (approvals, billing), member = Client Team Member (read-only). */
export type ClientRole = "admin" | "member";
export type SessionUser = {
  userId: string; agencyId: string; agencyName: string; role: Role;
  fullName: string; email: string; clientIds: string[]; clientRole: ClientRole | null; mustChangePassword: boolean;
};

export const ROLE_LABEL: Record<Role, string> = { owner: "Super Admin", admin: "Agency Admin", member: "Agency Team Member", client: "Client" };
export const roleLabel = (u: Pick<SessionUser, "role" | "clientRole">) =>
  u.role === "client" ? (u.clientRole === "member" ? "Client Team Member" : "Client Admin") : ROLE_LABEL[u.role];
export const isStaff = (u: SessionUser) => u.role === "owner" || u.role === "admin" || u.role === "member";
export const isAdmin = (u: SessionUser) => u.role === "owner" || u.role === "admin";

/** The two sign-in portals. Agency staff (Super Admin, Agency Admin, Team Member) use ADMIN LOGIN; client logins use CLIENT LOGIN. */
export type Portal = "admin" | "client";
export const portalForRole = (role: Role): Portal => (role === "client" ? "client" : "admin");
export const LOGIN_PATH: Record<Portal, string> = { admin: "/login/admin", client: "/login/client" };

/**
 * Client IP for rate limiting. The FIRST X-Forwarded-For entry is whatever the client sent (spoofable), so take the
 * entry appended by our own proxy chain instead: the last one by default (TRUSTED_PROXY_HOPS=1, Hostinger's CDN).
 */
export async function clientIp() {
  const h = await headers();
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS ?? 1) || 1);
  const xff = (h.get("x-forwarded-for") ?? "").split(",").map((v) => v.trim()).filter(Boolean);
  if (xff.length) return xff[Math.max(0, xff.length - hops)];
  return (h.get("x-real-ip") ?? "local").trim();
}

/**
 * Checks email + password for one portal and starts a session bound to it. The same error is returned for an unknown
 * email, a wrong password and a login that belongs to the other portal, so the form reveals nothing about accounts.
 */
export async function login(email: string, password: string, portal: Portal): Promise<{ ok: true; role: Role; mustChangePassword: boolean } | { ok: false; error: string }> {
  const env = readServerEnv();
  if (!env.ok) return { ok: false, error: `Server not configured: ${env.missing.join(", ")}` };
  // A single SELECT needs no transaction: one statement, fewer network round trips.
  const [row] = await db()<{ user_id: string; password_hash: string; active: boolean; role: Role; must_change_password: boolean }[]>`
    select c.user_id, c.password_hash, p.active, p.role, p.must_change_password
      from auth.users u join agency.credentials c on c.user_id = u.id join agency.profiles p on p.id = u.id
     where lower(u.email) = ${db().typed(email.toLowerCase(), OID.text)} limit 1`;
  const valid = verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !valid || !row.active || portalForRole(row.role) !== portal) return { ok: false, error: "Wrong email or password" };

  await startSession(row.user_id, portal);
  return { ok: true, role: row.role, mustChangePassword: row.must_change_password };
}

/** Issues a fresh session token (never reuses one the browser sent: prevents session fixation). */
export async function startSession(userId: string, portal: Portal) {
  const env = readServerEnv();
  if (!env.ok) throw new Error("Server not configured");
  const jar = await cookies();
  const previous = jar.get(SESSION_COOKIE)?.value;
  const token = newToken();
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  // One atomic statement (instead of a transaction of three): drop the session the browser had, the user's expired
  // sessions, and insert the new one.
  await db()`
    with dropped_previous as (delete from agency.sessions where token_hash = ${previous ? sha256(previous) : null}::text), -- null matches nothing
         dropped_expired as (delete from agency.sessions where user_id = ${userId}::uuid and expires_at < now())
    insert into agency.sessions (token_hash, user_id, expires_at, user_agent, portal)
    values (${sha256(token)}, ${userId}::uuid, now() + ${SESSION_DAYS + " days"}::interval, ${ua}, ${portal})`;
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: env.env.secureCookies, path: "/", maxAge: SESSION_DAYS * 86400,
  });
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await asSystem((tx) => tx`delete from agency.sessions where token_hash = ${sha256(token)}`);
  jar.delete(SESSION_COOKIE);
}

/** Ends every session of the signed-in user, including this one. */
export async function logoutEverywhere(userId: string) {
  await asSystem((tx) => tx`delete from agency.sessions where user_id = ${userId}`);
  (await cookies()).delete(SESSION_COOKIE);
}

/** The signed-in user for this request, or null. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (!readServerEnv().ok) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // One statement outside a transaction (a single SELECT is atomic) with a typed parameter: one network round trip.
  const [r] = await db()<{ id: string; agency_id: string; agency_name: string; role: Role; full_name: string; email: string; active: boolean; must_change_password: boolean; portal: Portal | null; clients: { client_id: string; client_role: ClientRole }[] }[]>`
    select p.id, p.agency_id, coalesce(a.brand_name, a.name) as agency_name, p.role, p.full_name, coalesce(p.email, u.email) as email, p.active, p.must_change_password, s.portal,
           coalesce((select json_agg(json_build_object('client_id', cu.client_id, 'client_role', cu.client_role)) from agency.client_users cu where cu.user_id = p.id), '[]'::json) as clients
      from agency.sessions s
      join agency.profiles p on p.id = s.user_id
      join agency.agencies a on a.id = p.agency_id
      join auth.users u on u.id = p.id
     where s.token_hash = ${db().typed(sha256(token), OID.text)} and s.expires_at > now()`;
  if (!r || !r.active) return null;
  if (r.portal !== portalForRole(r.role)) return null; // admin and client sessions are separate: a session is valid only for its own portal
  const clients = r.clients;
  return {
    userId: r.id, agencyId: r.agency_id, agencyName: r.agency_name, role: r.role,
    fullName: r.full_name, email: r.email, clientIds: clients.map((c) => c.client_id),
    clientRole: r.role === "client" ? (clients.some((c) => c.client_role === "admin") ? "admin" : "member") : null,
    mustChangePassword: r.must_change_password,
  };
});

/** Signed-in user who may still have to replace a temporary password (only the change-password page uses this). */
export async function requireUserAllowingPasswordChange(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  return u;
}

/** Signed-in user. A user with a temporary password is sent to change it before anything else, server-side. */
export async function requireUser(): Promise<SessionUser> {
  const u = await requireUserAllowingPasswordChange();
  if (u.mustChangePassword) redirect("/change-password");
  return u;
}

export async function requireStaff(): Promise<SessionUser> {
  const u = await requireUser();
  if (!isStaff(u)) redirect("/portal");
  return u;
}

/** Super Admin or Agency Admin. */
export async function requireAdmin(): Promise<SessionUser> {
  const u = await requireUser();
  if (!isAdmin(u)) redirect("/dashboard?error=Only+an+agency+admin+can+do+that");
  return u;
}

/** Super Admin only: billing, integrations, AI agent setup, system monitoring. */
export async function requireOwner(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== "owner") redirect("/dashboard?error=Only+the+Super+Admin+can+do+that");
  return u;
}
