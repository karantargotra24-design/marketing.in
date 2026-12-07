import { asUser } from "@/db/sql";
import { isAdmin, requireUser, roleLabel, SESSION_COOKIE, type ClientRole, type Role } from "@/services/auth";
import { cookies } from "next/headers";
import { asSystem } from "@/db/sql";
import { sha256 } from "@/lib/password";
import { SystemPanel } from "./System";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, CardHeader, PageHeader, Tabs } from "@/ui/kit";
import { AddMemberModal, AgencyForm, PasswordForm, ResetPasswordModal } from "./SettingsForms";
import { setActiveAction, setRoleAction, signOutEverywhereAction, signOutOtherSessionsAction } from "./actions";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await requireUser();
  const owner = u.role === "owner";
  const admin = isAdmin(u);
  const manageable = (r: Role) => r !== "owner" && (owner || r !== "admin");
  const staffUser = u.role !== "client";
  const { tab = staffUser ? "team" : "account" } = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const sessions = tab === "account" ? await asSystem((tx) => tx<{ id: string; user_agent: string | null; created_at: Date; current: boolean }[]>`
    select id, user_agent, created_at, token_hash = ${sha256(token)} as current from agency.sessions where user_id = ${u.userId} and expires_at > now() order by created_at desc`) : [];
  const d = await asUser(u.userId, async (tx) => ({
    agency: (await tx<{ name: string; brand_name: string | null; report_footer: string | null }[]>`select name, brand_name, report_footer from agency.agencies where id = ${u.agencyId}`)[0],
    people: await tx<{ id: string; full_name: string; email: string | null; role: Role; client_role: ClientRole | null; client_name: string | null; active: boolean; created_at: Date }[]>`
      select p.id, p.full_name, p.email, p.role, cu.client_role, c.name as client_name, p.active, p.created_at from agency.profiles p
        left join agency.client_users cu on cu.user_id = p.id left join agency.clients c on c.id = cu.client_id
       order by array_position(array['owner','admin','member','client'], p.role), p.full_name`,
    logs: admin && tab === "audit" ? await tx<{ id: number; action: string; entity: string; entity_id: string | null; details: Record<string, unknown>; created_at: Date; actor: string | null; actor_type: string }[]>`
      select l.id, l.action, l.entity, l.entity_id, l.details, l.created_at, p.full_name as actor, l.actor_type from agency.audit_logs l left join agency.profiles p on p.id = l.actor_user_id order by l.created_at desc limit 300` : [],
  }));
  const tabs = [...(staffUser ? [{ key: "team", label: "Team & access", href: "/settings" }, { key: "agency", label: "Agency & branding", href: "/settings?tab=agency" }] : []),
    { key: "account", label: "My account", href: "/settings?tab=account" },
    ...(owner ? [{ key: "system", label: "System", href: "/settings?tab=system" }] : []),
    ...(admin ? [{ key: "audit", label: "Audit log", href: "/settings?tab=audit" }] : [])];
  return (
    <>
      <PageHeader title="Settings" description={`${d.agency.brand_name ?? d.agency.name} · you are ${roleLabel(u)}`} />
      <Tabs active={tab} items={tabs} />
      {tab === "system" && owner && <SystemPanel u={u} />}
      {tab === "account" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card><CardHeader title="Change password" /><div className="p-5"><PasswordForm /></div></Card>
          <Card className="overflow-hidden"><CardHeader title="Active sessions" description="Sessions expire after 14 days" actions={<div className="flex gap-3">{sessions.length > 1 && <form action={signOutOtherSessionsAction}><button className="text-[12.5px] underline">Sign out other devices</button></form>}<form action={signOutEverywhereAction}><button className="text-[12.5px] text-bad underline">Sign out everywhere</button></form></div>} />
            <ul className="divide-y divide-line text-[12.5px]">{sessions.map((s) => <li key={s.id} className="px-5 py-2.5"><span className="block truncate">{s.user_agent ?? "Unknown device"}</span><span className="text-faint">{formatDateTime(s.created_at)}{s.current && " · this device"}</span></li>)}</ul></Card>
        </div>
      )}
      {tab === "agency" && staffUser && (
        <Card className="max-w-2xl"><CardHeader title="Agency & white-label" description={admin ? undefined : "Only an Agency Admin can change these."} />
          <div className="p-5">{admin ? <AgencyForm brand={d.agency.brand_name ?? d.agency.name} footer={d.agency.report_footer ?? ""} /> : <p className="text-[13px]">{d.agency.brand_name ?? d.agency.name}</p>}</div></Card>
      )}
      {tab === "team" && staffUser && (
        <Card className="overflow-hidden">
          <CardHeader title="People" description="Super Admin (everything), Agency Admin (team + agency settings), Agency Team Member (all client work), Client Admin (own portal, approvals, billing), Client Team Member (own portal, read-only). Enforced on the server and in the database." actions={admin ? <AddMemberModal canAddAdmin={owner} /> : undefined} />
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Added</th><th /></tr></thead>
            <tbody>{d.people.map((p) => (
              <tr key={p.id + (p.client_name ?? "")}><td className="font-medium">{p.full_name || "—"}</td><td className="text-muted">{p.email}</td>
                <td><Badge tone={p.role === "owner" ? "accent" : p.role === "admin" ? "accent" : p.role === "member" ? "info" : "neutral"}>{roleLabel({ role: p.role, clientRole: p.client_role })}</Badge>{p.client_name && <span className="ml-1.5 text-[12px] text-muted">{p.client_name}</span>}</td>
                <td><Badge tone={p.active ? "good" : "neutral"}>{p.active ? "active" : "disabled"}</Badge></td><td className="text-[12.5px] text-muted">{formatDateTime(p.created_at)}</td>
                <td className="text-right">{admin && p.id !== u.userId && manageable(p.role) && (
                  <div className="flex items-center justify-end gap-3">
                    {owner && (p.role === "admin" || p.role === "member") && <form action={setRoleAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="role" value={p.role === "admin" ? "member" : "admin"} /><button className="text-[12.5px] text-muted underline hover:text-ink">{p.role === "admin" ? "Make Team Member" : "Make Agency Admin"}</button></form>}
                    <ResetPasswordModal id={p.id} name={p.full_name || p.email || "user"} />
                    <form action={setActiveAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} /><button className="text-[12.5px] text-muted underline hover:text-ink">{p.active ? "Disable" : "Enable"}</button></form>
                  </div>)}</td></tr>))}
            </tbody></table></div>
        </Card>
      )}
      {tab === "audit" && admin && (
        <Card className="overflow-hidden"><CardHeader title="Audit log" description="Append-only. Latest 300 entries. Readable by Super Admin and Agency Admins." />
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>{d.logs.map((l) => (
              <tr key={l.id}><td className="whitespace-nowrap text-[12.5px] text-muted">{formatDateTime(l.created_at)}</td><td>{l.actor ?? l.actor_type}</td><td><code className="text-[12px]">{l.action}</code></td>
                <td className="text-muted">{l.entity}</td><td className="max-w-[360px] truncate text-[12px] text-muted">{Object.keys(l.details).length ? JSON.stringify(l.details) : ""}</td></tr>))}
            </tbody></table></div></Card>
      )}
    </>
  );
}
