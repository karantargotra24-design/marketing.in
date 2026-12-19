import "server-only";
import { asSystem } from "@/db/sql";
import { Ga4Error, propertyTraffic, readServiceAccount, type Ga4Traffic } from "@/integrations/ga4";
import { isProviderDisabled } from "@/integrations/state";

export type TrafficBlock = { data: Ga4Traffic } | { note: string } | null;

/**
 * GA4 website traffic for a client report. Null when GA4 isn't configured, is switched off, or the client has no property ID.
 * The caller has already checked that the viewer may see this client's report.
 */
export async function loadTraffic(clientId: string, days: number): Promise<TrafficBlock> {
  if (!readServiceAccount()) return null;
  const [c] = await asSystem((tx) => tx<{ agency_id: string; ga4_property_id: string | null }[]>`select agency_id, ga4_property_id from agency.clients where id = ${clientId}`);
  if (!c?.ga4_property_id || (await isProviderDisabled(c.agency_id, "ga4"))) return null;
  try { return { data: await propertyTraffic(c.ga4_property_id, days) }; }
  catch (e) { return { note: e instanceof Ga4Error ? e.message : "Google Analytics data could not be loaded" }; }
}
