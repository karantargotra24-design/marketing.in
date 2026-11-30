import "server-only";
import type { Tx } from "./sql";
import { subscriptionAllowsPortal } from "@/services/billing";

/** Server-side gate for client portal data (runs as the client user under RLS). */
export async function portalAllowed(tx: Tx, clientId: string) {
  const [c] = await tx<{ portal_requires_subscription: boolean }[]>`select portal_requires_subscription from agency.clients where id = ${clientId}`;
  const subs = await tx<{ status: string }[]>`select status from agency.client_subscriptions where client_id = ${clientId}`;
  return subscriptionAllowsPortal(Boolean(c?.portal_requires_subscription), subs.map((s) => s.status));
}
