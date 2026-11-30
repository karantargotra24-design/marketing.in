"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireOwner } from "@/services/auth";
import { testIntegration } from "@/integrations/catalog";
import { sendWebhook } from "@/integrations/channels";
import { isTestable, type TestResult } from "@/integrations/providerTests";
import { recordTest } from "@/integrations/record";
import { SWITCHABLE } from "@/integrations/state";
import { rateLimit } from "@/lib/rateLimit";
import { fail, ok, type ActionState } from "@/lib/actionState";

const withWarnings = (r: TestResult) => (r.warnings.length ? `${r.detail}. Note: ${r.warnings.join("; ")}` : r.detail);

/** Runs a real read-only call to the provider. Only a passing call counts as "Connected". */
export async function testIntegrationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const id = z.string().max(40).refine(isTestable).parse(fd.get("id"));
  if (!rateLimit(`itest:${u.userId}`, 10, 60_000).ok) return fail("Too many tests, wait a minute");
  const r = await testIntegration(id);
  if (r.kind === "not_configured") return fail(r.detail); // nothing to record: no credentials on the server
  await asUser(u.userId, async (tx) => {
    await recordTest(tx, u.agencyId, id, r);
    await audit(tx, u, "integration.test", "integration", null, { provider: id, ok: r.ok, kind: r.kind });
  });
  revalidatePath("/integrations");
  return r.ok ? ok(withWarnings(r)) : fail(r.detail);
}

/**
 * Disconnect = the agency stops using the provider: every send, sync, call or AI reply is skipped with a clear reason.
 * Credentials stay in the server environment (remove them in hPanel to revoke fully).
 * Reconnect = switch back on and immediately re-run the live test, so the status is verified, not assumed.
 */
export async function setIntegrationEnabledAction(fd: FormData) {
  const u = await requireOwner();
  const id = z.enum(SWITCHABLE).parse(fd.get("id"));
  const enabled = fd.get("enabled") === "1";
  const r = enabled ? await testIntegration(id) : null;
  await asUser(u.userId, async (tx) => {
    await tx`insert into agency.integrations (agency_id, provider, enabled) values (${u.agencyId}, ${id}, ${enabled})
             on conflict (agency_id, provider) do update set enabled = excluded.enabled, updated_at = now()`;
    if (r && r.kind !== "not_configured") await recordTest(tx, u.agencyId, id, r);
    await audit(tx, u, enabled ? "integration.reconnect" : "integration.disconnect", "integration", null, { provider: id, ...(r ? { ok: r.ok } : {}) });
  });
  revalidatePath("/integrations");
}

/** Sends one signed sample payload (no real lead data) to an HTTPS URL to prove outbound webhook delivery. */
export async function sendTestWebhookAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const parsed = z.string().trim().max(500).url().safeParse(fd.get("url"));
  if (!parsed.success || !parsed.data.startsWith("https://")) return fail("Enter a full https:// URL");
  if (!rateLimit(`whtest:${u.userId}`, 5, 60_000).ok) return fail("Too many tests, wait a minute");
  const host = new URL(parsed.data).hostname;
  const r = await sendWebhook(parsed.data, { event: "test", sent_at: new Date().toISOString(), test: true,
    lead: { id: "00000000-0000-0000-0000-000000000000", name: "Test Lead (sample)", phone: "+910000000000", email: "test@example.com", source: "test",
      city: "Jammu", interest: "Sample", budget: null, score: 50, stage: "new", tags: ["test"] } });
  const signed = Boolean(process.env.OUTBOUND_WEBHOOK_SECRET?.trim());
  const result: TestResult = r.status === "ok"
    ? { ok: true, kind: "ok", detail: `Delivered to ${host} (${r.detail})${signed ? ", signed" : ", unsigned"}`, warnings: signed ? [] : ["Set OUTBOUND_WEBHOOK_SECRET to sign payloads"] }
    : { ok: false, kind: "network", detail: `Delivery to ${host} failed: ${r.detail}`, warnings: [] };
  await asUser(u.userId, async (tx) => {
    await recordTest(tx, u.agencyId, "outbound_webhook", result); // only the host is stored, never the full URL
    await audit(tx, u, "integration.test", "integration", null, { provider: "outbound_webhook", ok: result.ok, host });
  });
  revalidatePath("/integrations");
  return result.ok ? ok(withWarnings(result)) : fail(result.detail);
}
