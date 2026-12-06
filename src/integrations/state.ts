import "server-only";
import { asSystem, type Tx } from "@/db/sql";

/** Providers an owner can switch off in the Integrations control center without removing credentials. */
export const SWITCHABLE = ["free_ai", "anthropic", "whatsapp", "email", "meta_ads", "google_ads", "razorpay", "voice", "ga4", "meta_leads"] as const;
export type ProviderId = (typeof SWITCHABLE)[number];

export const DISABLED_DETAIL: Record<ProviderId, string> = {
  free_ai: "Free AI is switched off in Integrations", anthropic: "Claude AI is switched off in Integrations", whatsapp: "WhatsApp is switched off in Integrations", email: "Email is switched off in Integrations",
  meta_ads: "Meta Ads sync is switched off in Integrations", google_ads: "Google Ads sync is switched off in Integrations",
  razorpay: "Razorpay is switched off in Integrations", voice: "Voice calling is switched off in Integrations",
  ga4: "Google Analytics is switched off in Integrations",
  meta_leads: "Meta Lead Ads is switched off in Integrations",
};

/** True when the agency switched the provider off. Absent row = enabled (default). */
export async function isProviderDisabled(agencyId: string, id: ProviderId, tx?: Tx): Promise<boolean> {
  const q = (t: Tx) => t<{ enabled: boolean }[]>`select enabled from agency.integrations where agency_id = ${agencyId} and provider = ${id}`;
  const [r] = tx ? await q(tx) : await asSystem(q);
  return r ? !r.enabled : false;
}
