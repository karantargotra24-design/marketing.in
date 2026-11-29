import "server-only";
import { asSystem } from "@/db/sql";
import { hashPassword } from "@/lib/password";
import type { SessionUser } from "./auth";

/**
 * Owner-only: creates a login (team member or client portal user) in the owner's agency.
 * Privileged because it writes auth.users and credentials; callers must have checked role === "owner".
 */
export async function createLogin(owner: SessionUser, input: { email: string; fullName: string; password: string; role: "member" | "client"; clientId?: string | null }) {
  if (owner.role !== "owner") throw new Error("Only the owner can add logins");
  const email = input.email.trim().toLowerCase();
  return asSystem(async (tx) => {
    const [exists] = await tx`select 1 from auth.users where lower(email) = ${email}`;
    if (exists) throw new Error("A login with this email already exists");
    if (input.role === "client") {
      const [c] = await tx`select 1 from agency.clients where id = ${input.clientId ?? null} and agency_id = ${owner.agencyId}`;
      if (!c) throw new Error("Client not found");
    }
    const [user] = await tx<{ id: string }[]>`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id`;
    await tx`insert into agency.credentials (user_id, password_hash) values (${user.id}, ${hashPassword(input.password)})`;
    await tx`insert into agency.profiles (id, agency_id, full_name, role, email) values (${user.id}, ${owner.agencyId}, ${input.fullName}, ${input.role}, ${email})`;
    if (input.role === "client") await tx`insert into agency.client_users (user_id, client_id, agency_id) values (${user.id}, ${input.clientId!}, ${owner.agencyId})`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
             values (${owner.agencyId}, 'user', ${owner.userId}, 'login.create', 'profile', ${user.id}, ${tx.json({ email, role: input.role })})`;
    return user.id;
  });
}

export async function setLoginActive(owner: SessionUser, userId: string, active: boolean) {
  if (owner.role !== "owner" || userId === owner.userId) throw new Error("Not allowed");
  await asSystem(async (tx) => {
    await tx`update agency.profiles set active = ${active} where id = ${userId} and agency_id = ${owner.agencyId} and role <> 'owner'`;
    if (!active) await tx`delete from agency.sessions where user_id = ${userId}`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
             values (${owner.agencyId}, 'user', ${owner.userId}, ${active ? "login.enable" : "login.disable"}, 'profile', ${userId}, '{}'::jsonb)`;
  });
}
