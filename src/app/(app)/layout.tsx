import Link from "next/link";
import { Search } from "lucide-react";
import { asUser } from "@/db/sql";
import { listNotifications } from "@/db/crm";
import { isStaff, requireUser, roleLabel } from "@/services/auth";
import { ensureDefaultAgents } from "@/services/aiService";
import { relativeTime } from "@/lib/format";
import { Sidebar, type NavGroup } from "@/ui/Sidebar";
import { ThemeToggle } from "@/ui/theme";
import { NotificationsMenu, UserMenu } from "@/ui/TopbarMenus";
import { signOut } from "../login/actions";
import { markAllNotificationsRead } from "./shellActions";
import { portalContext } from "@/services/entitlements";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const staff = isStaff(u);
  const { notifs, openTasks } = await asUser(u.userId, async (tx) => {
    if (u.role === "owner") await ensureDefaultAgents(tx, u.agencyId);
    const notifs = await listNotifications(tx, u.userId);
    const [t] = staff ? await tx<{ n: number }[]>`select count(*)::int as n from agency.tasks where status = 'open' and due_at < now() + interval '1 day'` : [{ n: 0 }];
    return { notifs, openTasks: t.n };
  });

  // Clients see only the modules their plan includes (the pages and actions enforce this again on the server).
  const pf = staff ? null : (await portalContext(u))?.access.features;
  const groups: NavGroup[] = staff ? [
    { label: "Overview", items: [{ href: "/dashboard", label: "Dashboard", icon: "dashboard" }] },
    { label: "CRM", items: [
      { href: "/clients", label: "Clients", icon: "clients" }, { href: "/leads", label: "Leads", icon: "leads" }, { href: "/conversations", label: "Conversations", icon: "conversations" }, { href: "/calendar", label: "Calendar", icon: "appointments" },
      { href: "/tasks", label: "Tasks", icon: "tasks", badge: openTasks } ] },
    { label: "Intelligence", items: [{ href: "/ai", label: "AI Center", icon: "ai" }, { href: "/voice", label: "Voice & calls", icon: "voice" }] },
    { label: "Marketing", items: [{ href: "/marketing", label: "Campaigns", icon: "campaigns" }, { href: "/content", label: "Content calendar", icon: "calendar" }, { href: "/forms", label: "Lead forms", icon: "forms" }] },
    { label: "Operations", items: [{ href: "/automations", label: "Automations", icon: "automations" }, { href: "/reports", label: "Reports", icon: "reports" }] },
    { label: "Admin", items: [{ href: "/integrations", label: "Integrations", icon: "integrations" }, { href: "/billing", label: "Billing", icon: "billing" }, { href: "/settings", label: "Settings", icon: "settings" }] },
  ] : [
    { label: "Your workspace", items: [{ href: "/portal", label: "Overview", icon: "portal" as const },
      ...(pf?.leads ? [{ href: "/portal/leads", label: "Leads", icon: "leads" as const }] : []),
      ...(pf?.content ? [{ href: "/portal/content", label: u.clientRole === "member" ? "Content" : "Content approvals", icon: "calendar" as const }] : []),
      ...(u.clientRole === "admin" ? [{ href: "/portal/billing", label: "Billing", icon: "billing" as const }] : [])] },
  ];

  return (
    <div className="flex min-h-screen">
      <Sidebar groups={groups} agencyName={u.agencyName} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/85 px-4 pl-14 backdrop-blur lg:px-8">
          {staff ? (
            <form action="/leads" className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <input name="q" placeholder="Search leads by name, phone, email…" aria-label="Search leads" className="input h-9 bg-surface pl-9" />
            </form>
          ) : <Link href="/portal" className="text-[13.5px] font-medium">Client portal</Link>}
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <NotificationsMenu markAllRead={markAllNotificationsRead}
              items={notifs.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: Boolean(n.read_at), when: relativeTime(n.created_at) }))} />
            <UserMenu name={u.fullName} email={u.email} role={roleLabel(u)} signOut={signOut} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-7 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
