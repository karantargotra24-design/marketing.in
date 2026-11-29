import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, CardHeader, PageHeader, Tabs } from "@/ui/kit";
import { AddMemberModal, AgencyForm } from "./SettingsForms";
import { setActiveAction } from "./actions";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await requireStaff();
  const owner = u.role === "owner";
  const { tab = "team" } = await searchParams;
  const d = await asUser(u.userId, async (tx) => ({
    agency: (await tx<{ name: string; brand_name: string | null; report_footer: string | null }[]>`select name, brand_name, report_footer from agency.agencies where id = ${u.agencyId}`)[0],
    people: await tx<{ id: string; full_name: string; email: string | null; role: string; active: boolean; created_at: Date }[]>`select id, full_name, email, role, active, created_at from agency.profiles order by role, full_name`,
    logs: owner && tab === "audit" ? await tx<{ id: number; action: string; entity: string; entity_id: string | null; details: Record<string, unknown>; created_at: Date; actor: string | null; actor_type: string }[]>`
      select l.id, l.action, l.entity, l.entity_id, l.details, l.created_at, p.full_name as actor, l.actor_type from agency.audit_logs l left join agency.profiles p on p.id = l.actor_user_id order by l.created_at desc limit 300` : [],
  }));
  const tabs = [{ key: "team", label: "Team & access", href: "/settings" }, { key: "agency", label: "Agency & branding", href: "/settings?tab=agency" }, ...(owner ? [{ key: "audit", label: "Audit log", href: "/settings?tab=audit" }] : [])];
  return (
    <>
      <PageHeader title="Settings" description={`${d.agency.brand_name ?? d.agency.name} · you are ${u.role}`} />
      <Tabs active={tab} items={tabs} />
      {tab === "agency" && (
        <Card className="max-w-2xl"><CardHeader title="Agency & white-label" description={owner ? undefined : "Only the owner can change these."} />
          <div className="p-5">{owner ? <AgencyForm brand={d.agency.brand_name ?? d.agency.name} footer={d.agency.report_footer ?? ""} /> : <p className="text-[13px]">{d.agency.brand_name ?? d.agency.name}</p>}</div></Card>
      )}
      {tab === "team" && (
        <Card className="overflow-hidden">
          <CardHeader title="People" description="Roles: owner (everything), member (all client work), client (own portal only). Access is enforced in the database." actions={owner ? <AddMemberModal /> : undefined} />
          <table className="tbl"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Added</th><th /></tr></thead>
            <tbody>{d.people.map((p) => (
              <tr key={p.id}><td className="font-medium">{p.full_name || "—"}</td><td className="text-muted">{p.email}</td><td><Badge tone={p.role === "owner" ? "accent" : p.role === "member" ? "info" : "neutral"}>{p.role}</Badge></td>
                <td><Badge tone={p.active ? "good" : "neutral"}>{p.active ? "active" : "disabled"}</Badge></td><td className="text-[12.5px] text-muted">{formatDateTime(p.created_at)}</td>
                <td className="text-right">{owner && p.role !== "owner" && <form action={setActiveAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} /><button className="text-[12.5px] text-muted underline hover:text-ink">{p.active ? "Disable" : "Enable"}</button></form>}</td></tr>))}
            </tbody></table>
        </Card>
      )}
      {tab === "audit" && owner && (
        <Card className="overflow-hidden"><CardHeader title="Audit log" description="Append-only. Latest 300 entries. Readable by the owner only." />
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>{d.logs.map((l) => (
              <tr key={l.id}><td className="whitespace-nowrap text-[12.5px] text-muted">{formatDateTime(l.created_at)}</td><td>{l.actor ?? l.actor_type}</td><td><code className="text-[12px]">{l.action}</code></td>
                <td className="text-muted">{l.entity}</td><td className="max-w-[360px] truncate text-[12px] text-muted">{Object.keys(l.details).length ? JSON.stringify(l.details) : ""}</td></tr>))}
            </tbody></table></div></Card>
      )}
    </>
  );
}
