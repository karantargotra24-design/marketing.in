import "server-only";
import { asSystem } from "@/db/sql";
import { hashPassword } from "@/lib/password";
import { limitBlock } from "./entitlements";
import type { ClientRole, Role, SessionUser } from "./auth";

/**
 * Who may manage whom (enforced here, server-side; RLS also limits Agency Admins):
 * - Super Admin (owner): creates/disables/resets Agency Admins, team members and client logins.
 * - Agency Admin (admin): creates/disables/resets team members and client logins, never admins or the owner.
 * New logins get a temporary password and must replace it at first sign-in.
 */
const canManage = (actor: SessionUser, targetRole: Role) =>
  targetRole !== "owner" && (actor.role === "owner" || (actor.role === "admin" && targetRole !== "admin"));

export async function createLogin(actor: SessionUser, input: {
  email: string; fullName: string; password: string; role: "admin" | "member" | "client"; clientId?: string | null; clientRole?: ClientRole;
}) {
  if (!canManage(actor, input.role)) throw new Error(input.role === "admin" ? "Only the Super Admin can add Agency Admins" : "Not allowed");
  const email = input.email.trim().toLowerCase();
  return asSystem(async (tx) => {
    const [exists] = await tx`select 1 from auth.users where lower(email) = ${email}`;
    if (exists) throw new Error("A login with this email already exists");
    if (input.role === "client") {
      const [c] = await tx`select 1 from agency.clients where id = ${input.clientId ?? null} and agency_id = ${actor.agencyId}`;
      if (!c) throw new Error("Client not found");
      const blocked = await limitBlock(tx, input.clientId!, "portal_users"); // plan seat limit (0 while suspended)
      if (blocked) throw new Error(blocked);
    }
    const [user] = await tx<{ id: string }[]>`select agency.create_login_user(${email}) as id`;
    await tx`insert into agency.credentials (user_id, password_hash) values (${user.id}, ${hashPassword(input.password)})`;
    await tx`insert into agency.profiles (id, agency_id, full_name, role, email, must_change_password) values (${user.id}, ${actor.agencyId}, ${input.fullName}, ${input.role}, ${email}, true)`;
    if (input.role === "client") await tx`insert into agency.client_users (user_id, client_id, agency_id, client_role) values (${user.id}, ${input.clientId!}, ${actor.agencyId}, ${input.clientRole ?? "admin"})`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
             values (${actor.agencyId}, 'user', ${actor.userId}, 'login.create', 'profile', ${user.id}, ${tx.json({ email, role: input.role, clientRole: input.clientRole ?? null })})`;
    return user.id;
  });
}

async function target(tx: Parameters<Parameters<typeof asSystem>[0]>[0], actor: SessionUser, userId: string) {
  const [t] = await tx<{ role: Role }[]>`select role from agency.profiles where id = ${userId} and agency_id = ${actor.agencyId}`;
  if (!t || userId === actor.userId || !canManage(actor, t.role)) throw new Error("Not allowed");
  return t;
}

export async function setLoginActive(actor: SessionUser, userId: string, active: boolean) {
  await asSystem(async (tx) => {
    await target(tx, actor, userId);
    await tx`update agency.profiles set active = ${active} where id = ${userId} and agency_id = ${actor.agencyId}`;
    if (!active) await tx`delete from agency.sessions where user_id = ${userId}`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
             values (${actor.agencyId}, 'user', ${actor.userId}, ${active ? "login.enable" : "login.disable"}, 'profile', ${userId}, '{}'::jsonb)`;
  });
}

/** Sets a new temporary password, signs the user out everywhere and forces a change at next sign-in. */
export async function resetLoginPassword(actor: SessionUser, userId: string, tempPassword: string) {
  await asSystem(async (tx) => {
    await target(tx, actor, userId);
    await tx`update agency.credentials set password_hash = ${hashPassword(tempPassword)}, reset_token_hash = null, reset_expires_at = null, updated_at = now() where user_id = ${userId}`;
    await tx`update agency.profiles set must_change_password = true where id = ${userId}`;
    await tx`delete from agency.sessions where user_id = ${userId}`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
             values (${actor.agencyId}, 'user', ${actor.userId}, 'login.password_reset', 'profile', ${userId}, '{}'::jsonb)`;
  });
}

/** Super Admin only: move a staff login between Agency Admin and Agency Team Member. */
export async function setStaffRole(actor: SessionUser, userId: string, role: "admin" | "member") {
  if (actor.role !== "owner") throw new Error("Only the Super Admin can change roles");
  await asSystem(async (tx) => {
    const t = await target(tx, actor, userId);
    if (t.role !== "admin" && t.role !== "member") throw new Error("Only staff roles can be changed");
    await tx`update agency.profiles set role = ${role} where id = ${userId}`;
    await tx`delete from agency.sessions where user_id = ${userId}`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
             values (${actor.agencyId}, 'user', ${actor.userId}, 'login.role_change', 'profile', ${userId}, ${tx.json({ role })})`;
  });
}
