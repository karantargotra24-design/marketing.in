import "server-only";
import { asSystem, type Tx } from "@/db/sql";
import { log } from "@/lib/log";
import { credentialFingerprint, isTestable, PROVIDER_ENV, runProviderTest, type TestResult } from "./providerTests";
import { isProviderDisabled, SWITCHABLE, type ProviderId } from "./state";
import { sendWebhook } from "./channels";
import { outboundSecret } from "./webhookSigning";
import { withoutAiGateway } from "@/lib/env";

const SAMPLE = () => ({ event: "test", sent_at: new Date().toISOString(), test: true,
  lead: { id: "00000000-0000-0000-0000-000000000000", name: "Test Lead (sample)", phone: "+910000000000", email: "test@example.com", source: "test",
    city: "Jammu", interest: "Sample", budget: null, score: 50, stage: "new", tags: ["test"] } });

/** Signed sample delivery. No URL = the built-in receiver, which verifies the signature (proves signing end to end). */
export async function testOutboundWebhook(url: string | null): Promise<TestResult> {
  if (!outboundSecret()) return { ok: false, kind: "not_configured", detail: "OUTBOUND_WEBHOOK_SECRET is not set (32+ characters)", warnings: [] };
  const target = url ?? `${(process.env.APP_URL ?? "").replace(/\/$/, "")}/api/webhooks/outbound-verify`;
  const host = (() => { try { return new URL(target).hostname; } catch { return "invalid URL"; } })();
  const r = await sendWebhook(target, SAMPLE());
  if (r.status === "ok") return { ok: true, kind: "ok", detail: url ? `Signed sample delivered to ${host} (${r.detail})` : `Signed sample verified by the built-in receiver (${r.detail})`, warnings: [] };
  const why = r.detail === "HTTP 401" ? (url ? "receiver rejected the signature (HTTP 401)" : "built-in receiver rejected the signature (HTTP 401)") : r.detail;
  return { ok: false, kind: r.detail.startsWith("HTTP 4") ? "auth" : "network", detail: `Delivery to ${host} failed: ${why}`, warnings: [] };
}

/**
 * Stores a connection-test result. Only non-secret data is written: pass/fail, a plain-language detail (already redacted),
 * warnings, the error kind and a short HMAC fingerprint of the credentials (so a later credential change marks the result stale).
 * Returns whether the connected/failed state changed.
 */
export async function recordTest(tx: Tx, agencyId: string, provider: string, r: TestResult): Promise<{ changed: boolean }> {
  const [prev] = await tx<{ last_test_ok: boolean | null }[]>`select last_test_ok from agency.integrations where agency_id = ${agencyId} and provider = ${provider}`;
  const meta = { fp: credentialFingerprint(provider), kind: r.kind, detail: r.ok ? r.detail : null, warnings: r.warnings };
  await tx`insert into agency.integrations (agency_id, provider, config, last_tested_at, last_test_ok, last_error, last_success_at)
           values (${agencyId}, ${provider}, ${tx.json(meta as never)}, now(), ${r.ok}, ${r.ok ? null : r.detail.slice(0, 1000)}, ${r.ok ? new Date() : null})
           on conflict (agency_id, provider) do update set config = agency.integrations.config || excluded.config, last_tested_at = now(),
             last_test_ok = excluded.last_test_ok, last_error = excluded.last_error,
             last_success_at = coalesce(excluded.last_success_at, agency.integrations.last_success_at), updated_at = now()`;
  return { changed: prev?.last_test_ok !== r.ok };
}

/**
 * Daily re-verification (from the scheduler): re-tests every provider that has credentials and is switched on, so an expired,
 * revoked or rotated credential shows as "Connection failed" before a send or sync fails. Read-only calls only.
 */
export async function verifyAllIntegrations(deadline: number) {
  const agencies = await asSystem((tx) => tx<{ id: string }[]>`select id from agency.agencies`);
  const out: Record<string, string> = {};
  const signing = outboundSecret() ? await testOutboundWebhook(null) : null; // one signed self-check per run
  for (const a of agencies) {
    if (signing) await asSystem((tx) => recordTest(tx, a.id, "outbound_webhook", signing));
    for (const id of SWITCHABLE) {
      if (Date.now() > deadline) return { ...out, stopped: "time budget" };
      if (!isTestable(id) || (await isProviderDisabled(a.id, id as ProviderId))) continue;
      const r = await runProviderTest(id);
      if (r.kind === "not_configured") continue;
      await asSystem(async (tx) => {
        const { changed } = await recordTest(tx, a.id, id, r);
        if (changed) await tx`insert into agency.audit_logs (agency_id, actor_type, action, entity, details)
                              values (${a.id}, 'system', ${r.ok ? "integration.connected" : "integration.failed"}, 'integration', ${tx.json({ provider: id, kind: r.kind } as never)})`;
      });
      if (!r.ok) log.warn("integration.verify", { provider: id, kind: r.kind });
      out[id] = r.ok ? "ok" : r.kind;
    }
  }
  return signing ? { ...out, outbound_webhook: signing.ok ? "ok" : signing.kind } : out;
}

/**
 * Every scheduler tick (cheap, local check): a provider whose credentials appeared or changed since its last recorded test
 * (HMAC fingerprint differs) is re-tested right away, so new or rotated credentials are verified within ~15 minutes.
 * Unchanged credentials make no provider call. Read-only tests only.
 */
export async function verifyChangedCredentials(deadline: number) {
  const out: Record<string, string> = {};
  const agencies = await asSystem((tx) => tx<{ id: string }[]>`select id from agency.agencies`);
  let signing: TestResult | null = null;
  const ownEnv = withoutAiGateway();
  for (const a of agencies) {
    const rows = await asSystem((tx) => tx<{ provider: string; fp: string | null }[]>`
      select provider, config->>'fp' as fp from agency.integrations where agency_id = ${a.id}`);
    const fp = new Map(rows.map((r) => [r.provider, r.fp]));
    for (const id of [...SWITCHABLE, "outbound_webhook"]) {
      if (Date.now() > deadline) return { ...out, stopped: "time budget" };
      const configured = id === "outbound_webhook" ? Boolean(outboundSecret()) : PROVIDER_ENV[id]?.required.every((n) => ownEnv[n]?.trim());
      if (!configured || fp.get(id) === credentialFingerprint(id)) continue;
      if (id !== "outbound_webhook" && (await isProviderDisabled(a.id, id as ProviderId))) continue;
      const r = id === "outbound_webhook" ? (signing ??= await testOutboundWebhook(null)) : await runProviderTest(id);
      await asSystem(async (tx) => {
        await recordTest(tx, a.id, id, r);
        await tx`insert into agency.audit_logs (agency_id, actor_type, action, entity, details)
                 values (${a.id}, 'system', ${r.ok ? "integration.connected" : "integration.failed"}, 'integration', ${tx.json({ provider: id, kind: r.kind, reason: "credentials changed" } as never)})`;
      });
      out[id] = r.ok ? "ok" : r.kind;
    }
  }
  return out;
}
