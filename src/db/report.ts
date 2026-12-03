import "server-only";
import type { Tx } from "./sql";
import { overview } from "./dashboard";
import { campaignStats } from "./marketing";
import type { ReportData } from "@/ui/ReportView";

export async function loadReport(tx: Tx, clientId: string, days: number, showRecommendations: boolean): Promise<ReportData | null> {
  const [c] = await tx<{ name: string; industry: string | null; city: string | null; agency: string; footer: string | null }[]>`
    select c.name, c.industry, c.city, coalesce(a.brand_name, a.name) as agency, a.report_footer as footer
      from agency.clients c join agency.agencies a on a.id = c.agency_id where c.id = ${clientId}`;
  if (!c) return null;
  const [p] = await tx<{ n: number }[]>`select count(*)::int as n from agency.content_posts where client_id = ${clientId} and status = 'published' and scheduled_for > now() - ${days + " days"}::interval`;
  return { client: c, agency: { name: c.agency, footer: c.footer }, days, o: await overview(tx, clientId, days), camps: await campaignStats(tx, clientId, days), posted: p.n, showRecommendations };
}
