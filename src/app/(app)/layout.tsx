import Link from "next/link";
import { Search } from "lucide-react";
import { asUser } from "@/db/sql";
import { shellData } from "@/db/crm";
import { isStaff, requireUser, roleLabel } from "@/services/auth";
import { ensureDefaultAgents } from "@/services/aiService";
import { DEFAULT_AGENTS } from "@/services/aiAgents";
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
  // The shell needs one statement (one network round trip: the database is far from the app servers); the client's
  // plan is read at the same time on a separate connection. Clients see only the modules their plan includes
  // (the pages and actions enforce this again on the server).
  const [shell, portal] = await Promise.all([
    asUser(u.userId, async (tx) => {
      const keys = DEFAULT_AGENTS.map((a) => a.key);
      const s = await shellData(tx, u.userId, u.agencyId, keys);
      if (u.role === "owner" && s.agents < keys.length) await ensureDefaultAgents(tx, u.agencyId);
      return s;
    }),
    staff ? null : portalContext(u),
  ]);
  const notifs = shell.notifs, openTasks = staff ? shell.open_tasks : 0;
  const pf = portal?.access.features;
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
