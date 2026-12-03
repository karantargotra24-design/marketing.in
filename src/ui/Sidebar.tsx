"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BarChart3, Bot, CreditCard, Briefcase, CalendarCheck, CalendarDays, ClipboardList, CheckSquare, FileBarChart, LayoutDashboard, Menu, Megaphone, MessagesSquare, Phone, Plug, Settings, Users, Workflow, X } from "lucide-react";
import { cx } from "./kit";

const ICONS = { dashboard: LayoutDashboard, clients: Briefcase, leads: Users, tasks: CheckSquare, ai: Bot, voice: Phone, campaigns: Megaphone,
  calendar: CalendarDays, appointments: CalendarCheck, forms: ClipboardList, conversations: MessagesSquare, automations: Workflow, reports: FileBarChart, integrations: Plug, settings: Settings, portal: BarChart3, billing: CreditCard } as const;
export type NavGroup = { label: string; items: { href: string; label: string; icon: keyof typeof ICONS; badge?: number }[] };

export function Sidebar({ groups, agencyName }: { groups: NavGroup[]; agencyName: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const nav = (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 pb-4">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="mb-1 px-2.5 text-[11.5px] font-medium text-faint">{g.label}</p>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((it) => {
              const Icon = ICONS[it.icon];
              const active = path === it.href || (it.href !== "/" && path.startsWith(it.href + "/"));
              return (
                <li key={it.href}>
                  <Link href={it.href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
                    className={cx("flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors",
                      active ? "bg-surface-2 font-medium text-ink" : "text-muted hover:bg-surface-2 hover:text-ink")}>
                    <Icon className={cx("size-4 shrink-0", active && "text-accent")} strokeWidth={1.9} />
                    <span className="flex-1 truncate">{it.label}</span>
                    {!!it.badge && <span className="num rounded-md bg-accent-soft px-1.5 text-[11px] font-semibold text-accent">{it.badge}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
  const brand = (
    <div className="flex h-14 items-center gap-2.5 px-5">
      <span className="grid size-7 place-items-center rounded-md bg-accent-fill font-display text-[13px] font-bold text-white">S</span>
      <div className="min-w-0 leading-tight">
        <p className="truncate font-display text-[14px] font-bold">{agencyName}</p>
        <p className="text-[11px] text-faint">Growth OS</p>
      </div>
    </div>
  );
  return (
    <>
      <aside className="no-print sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r border-line bg-surface lg:flex">{brand}{nav}</aside>
      <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" className="no-print fixed left-3 top-2.5 z-30 grid size-9 place-items-center rounded-lg text-ink lg:hidden">
        <Menu className="size-5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[260px] flex-col bg-surface shadow-xl">
            <div className="flex items-center justify-between pr-3">{brand}
              <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="rounded-md p-1.5 text-muted"><X className="size-4" /></button>
            </div>
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
