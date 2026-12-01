import { asUser } from "@/db/sql";
import { listLeads } from "@/db/crm";
import { audit } from "@/db/audit";
import { getSessionUser, isStaff } from "@/services/auth";
import { toCsv } from "@/services/csv";

export async function GET(req: Request) {
  const u = await getSessionUser();
  if (!u || !isStaff(u) || u.mustChangePassword) return new Response("Not allowed", { status: 403 }); // temporary passwords must be replaced first
  const sp = new URL(req.url).searchParams;
  const id = (k: string) => { const v = sp.get(k); return v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined; };
  const leads = await asUser(u.userId, async (tx) => {
    const rows = await listLeads(tx, { clientId: id("client"), stageId: id("stage"), ownerId: sp.get("owner") === "none" ? "none" : id("owner"),
      source: sp.get("source") ?? undefined, grade: sp.get("grade") ?? undefined, q: sp.get("q")?.slice(0, 80), due: sp.get("due") ?? undefined, limit: 2000 });
    await audit(tx, u, "lead.export", "lead", null, { rows: rows.length });
    return rows;
  });
  const csv = toCsv(["Name", "Phone", "Email", "City", "Client", "Stage", "Score", "Source", "Interest", "Budget", "Value", "Owner", "Tags", "Next follow-up", "Created"],
    leads.map((l) => [l.name, l.phone, l.email, l.city, l.client_name, l.stage_label, l.score, l.source, l.interest, l.budget, l.value, l.owner_name, l.tags, l.next_follow_up_at, l.created_at]));
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" } });
}
