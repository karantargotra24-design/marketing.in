import "server-only";
import crypto from "node:crypto";
import { asSystem } from "@/db/sql";
import { hashPassword, newToken, sha256, verifyPassword } from "@/lib/password";
import { log } from "@/lib/log";
import { emailConfigured } from "./messaging";
import type { Role } from "./auth";

export const MIN_PASSWORD = 12;
const RESET_MINUTES = 30;

// ---------- first Super Admin (one-time setup) ----------

/**
 * Setup is open only while (a) SETUP_TOKEN (24+ characters) is set on the server and (b) no Super Admin exists.
 * Once an owner exists it is permanently locked, whatever the token. There is no public registration.
 */
export async function setupState(): Promise<{ open: boolean; reason?: "locked" | "no_token" }> {
  const [o] = await asSystem((tx) => tx`select 1 from agency.profiles where role = 'owner' limit 1`);
  if (o) return { open: false, reason: "locked" };
  if ((process.env.SETUP_TOKEN ?? "").length < 24) return { open: false, reason: "no_token" };
  return { open: true };
}

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(sha256(a)), y = Buffer.from(sha256(b));
  return crypto.timingSafeEqual(x, y);
};

export async function createFirstOwner(input: { setupToken: string; agencyName: string; fullName: string; email: string; password: string }): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const expected = process.env.SETUP_TOKEN ?? "";
  if (expected.length < 24) return { ok: false, error: "Setup is disabled on this server" };
  if (!sameSecret(input.setupToken, expected)) return { ok: false, error: "Setup key is not valid" };
  const email = input.email.trim().toLowerCase();
  return asSystem(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('scapeos.first_owner'))`; // two parallel submissions cannot both pass
    const [o] = await tx`select 1 from agency.profiles where role = 'owner' limit 1`;
    if (o) return { ok: false as const, error: "Setup has already been completed. Sign in instead." };
    const [exists] = await tx`select 1 from auth.users where lower(email) = ${email}`;
    if (exists) return { ok: false as const, error: "A login with this email already exists" };
    const [agency] = await tx<{ id: string }[]>`insert into agency.agencies (name, brand_name) values (${input.agencyName}, ${input.agencyName}) returning id`;
    const [user] = await tx<{ id: string }[]>`select agency.create_login_user(${email}) as id`;
    await tx`insert into agency.credentials (user_id, password_hash) values (${user.id}, ${hashPassword(input.password)})`;
    await tx`insert into agency.profiles (id, agency_id, full_name, role, email) values (${user.id}, ${agency.id}, ${input.fullName}, 'owner', ${email})`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
             values (${agency.id}, 'user', ${user.id}, 'setup.first_owner', 'profile', ${user.id}, '{}'::jsonb)`;
    return { ok: true as const, userId: user.id };
  });
}

// ---------- change password (also clears a forced change) ----------

export async function changeOwnPassword(userId: string, agencyId: string, current: string, next: string, keepSessionTokenHash: string): Promise<string | null> {
  return asSystem(async (tx) => {
    const [c] = await tx<{ password_hash: string }[]>`select password_hash from agency.credentials where user_id = ${userId}`;
    if (!c || !verifyPassword(current, c.password_hash)) return "Current password is wrong";
    await tx`update agency.credentials set password_hash = ${hashPassword(next)}, reset_token_hash = null, reset_expires_at = null, updated_at = now() where user_id = ${userId}`;
    await tx`update agency.profiles set must_change_password = false where id = ${userId}`;
    await tx`delete from agency.sessions where user_id = ${userId} and token_hash <> ${keepSessionTokenHash}`; // sign out other devices
    await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id) values (${agencyId}, 'user', ${userId}, 'auth.password_change', 'profile', ${userId})`;
    return null;
  });
}

// ---------- reset by email (only when Resend is configured) ----------

export const resetByEmailAvailable = () => emailConfigured();

/** Always resolves the same way whether or not the email exists (no account enumeration). */
export async function requestPasswordReset(emailRaw: string): Promise<void> {
  if (!resetByEmailAvailable()) return;
  const email = emailRaw.trim().toLowerCase();
  const token = newToken();
  const row = await asSystem(async (tx) => {
    const [r] = await tx<{ user_id: string; agency_id: string }[]>`
      update agency.credentials c set reset_token_hash = ${sha256(token)}, reset_expires_at = now() + ${RESET_MINUTES + " minutes"}::interval
        from auth.users u, agency.profiles p
       where c.user_id = u.id and p.id = u.id and p.active and lower(u.email) = ${email}
      returning c.user_id, p.agency_id`;
    if (r) await tx`insert into agency.audit_logs (agency_id, actor_type, action, entity, entity_id) values (${r.agency_id}, 'system', 'auth.reset_requested', 'profile', ${r.user_id})`;
    return r;
  });
  if (!row) return;
  const link = `${process.env.APP_URL ?? ""}/reset-password?token=${encodeURIComponent(token)}`;
  try {
    const res = await fetch(`${process.env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
      method: "POST", signal: AbortSignal.timeout(10000),
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [email], subject: "Reset your ScapeMedia Growth OS password",
        text: `Someone asked to reset the password for this account.\n\nSet a new password (link valid for ${RESET_MINUTES} minutes, single use):\n${link}\n\nIf this wasn't you, ignore this email; your password stays the same.` }),
    });
    if (!res.ok) await log.error("auth.reset_email", new Error(`Resend ${res.status}`), { agencyId: row.agency_id });
  } catch (e) {
    await log.error("auth.reset_email", e, { agencyId: row.agency_id });
  }
}

/** Returns the user's role on success (to send them to the right login page), or null. */
export async function completePasswordReset(token: string, next: string): Promise<Role | null> {
  if (!token) return null;
  return asSystem(async (tx) => {
    const [r] = await tx<{ user_id: string }[]>`
      update agency.credentials set password_hash = ${hashPassword(next)}, reset_token_hash = null, reset_expires_at = null, updated_at = now()
       where reset_token_hash = ${sha256(token)} and reset_expires_at > now() returning user_id`;
    if (!r) return null;
    await tx`update agency.profiles set must_change_password = false where id = ${r.user_id}`;
    await tx`delete from agency.sessions where user_id = ${r.user_id}`; // every device must sign in again
    const [p] = await tx<{ agency_id: string; role: Role }[]>`select agency_id, role from agency.profiles where id = ${r.user_id}`;
    await tx`insert into agency.audit_logs (agency_id, actor_type, action, entity, entity_id) values (${p.agency_id}, 'system', 'auth.reset_completed', 'profile', ${r.user_id})`;
    return p.role;
  });
}
