import "server-only";
import type { Tx } from "@/db/sql";
import { listClients, listStaff } from "@/db/crm";

export async function builderOptions(tx: Tx) {
  const clients = (await listClients(tx)).map((c) => ({ id: c.id, name: c.name }));
  const staff = (await listStaff(tx)).filter((s) => s.active).map((s) => ({ id: s.id, name: s.full_name || s.email || "Team member" }));
  const stages = (await tx<{ key: string }[]>`select distinct key from agency.pipeline_stages order by key`).map((s) => s.key);
  return { clients, staff, stages: stages.length ? stages : ["new", "contacted", "qualified", "won", "lost"] };
}
