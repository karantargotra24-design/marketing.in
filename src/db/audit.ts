import "server-only";
import type { Tx } from "./sql";
import type { SessionUser } from "@/services/auth";

/** Append-only audit trail (RLS: staff insert their own rows, only the owner can read). */
export async function audit(tx: Tx, u: SessionUser, action: string, entity: string, entityId?: string | null, details: Record<string, unknown> = {}) {
  await tx`insert into agency.audit_logs (agency_id, actor_type, actor_user_id, action, entity, entity_id, details)
           values (${u.agencyId}, 'user', ${u.userId}, ${action}, ${entity}, ${entityId ?? null}, ${tx.json(details as never)})`;
}
