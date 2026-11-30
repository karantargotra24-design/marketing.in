import "server-only";
import { asSystem, type Tx } from "@/db/sql";
import { log } from "@/lib/log";
import { credentialFingerprint, isTestable, runProviderTest, type TestResult } from "./providerTests";
import { isProviderDisabled, SWITCHABLE, type ProviderId } from "./state";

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
  for (const a of agencies) {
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
  return out;
}
