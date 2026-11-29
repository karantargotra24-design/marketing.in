"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireOwner } from "@/services/auth";
import { testIntegration } from "@/integrations/catalog";
import { rateLimit } from "@/lib/rateLimit";
import { fail, ok, type ActionState } from "@/lib/actionState";

export async function testIntegrationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const id = z.string().max(40).parse(fd.get("id"));
  if (!rateLimit(`itest:${u.userId}`, 10, 60_000).ok) return fail("Too many tests, wait a minute");
  const r = await testIntegration(id);
  await asUser(u.userId, async (tx) => {
    await tx`insert into agency.integrations (agency_id, provider, last_tested_at, last_test_ok, last_error) values (${u.agencyId}, ${id}, now(), ${r.ok}, ${r.ok ? null : r.detail})
             on conflict (agency_id, provider) do update set last_tested_at = now(), last_test_ok = excluded.last_test_ok, last_error = excluded.last_error, updated_at = now()`;
    await audit(tx, u, "integration.test", "integration", null, { provider: id, ok: r.ok });
  });
  revalidatePath("/integrations");
  return r.ok ? ok(r.detail) : fail(r.detail);
}
