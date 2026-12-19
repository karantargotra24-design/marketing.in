"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell } from "lucide-react";
import { cx } from "./kit";

function Popover({ button, children, label }: { button: ReactNode; children: (close: () => void) => ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, []);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="relative grid h-9 min-w-9 place-items-center rounded-lg px-1 text-muted hover:bg-surface-2 hover:text-ink">{button}</button>
      {open && <div className="absolute right-0 top-11 z-50 w-[340px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-line bg-surface shadow-xl">{children(() => setOpen(false))}</div>}
    </div>
  );
}

export type Notif = { id: string; title: string; body: string | null; link: string | null; read: boolean; when: string };

export function NotificationsMenu({ items, markAllRead }: { items: Notif[]; markAllRead: () => Promise<void> }) {
  const unread = items.filter((n) => !n.read).length;
  return (
    <Popover label={`Notifications${unread ? `, ${unread} unread` : ""}`} button={<><Bell className="size-[18px]" />{unread > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent ring-2 ring-surface" />}</>}>
      {(close) => (
        <>
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-[13.5px] font-semibold">Notifications</p>
            {unread > 0 && <form action={markAllRead}><button className="text-[12.5px] text-muted hover:text-ink">Mark all read</button></form>}
          </div>
          <ul className="max-h-[380px] overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-muted">You&apos;re all caught up.</li>}
            {items.map((n) => {
              const inner = (
                <div className="flex gap-3 px-4 py-3">
                  <span className={cx("mt-1.5 size-1.5 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-accent")} />
                  <div className="min-w-0">
                    <p className="text-[13px] text-ink">{n.title}</p>
                    {n.body && <p className="truncate text-[12.5px] text-muted">{n.body}</p>}
                    <p className="mt-0.5 text-[11.5px] text-faint">{n.when}</p>
                  </div>
                </div>
              );
              return <li key={n.id} className="border-b border-line last:border-0 hover:bg-surface-2">{n.link ? <Link href={n.link} onClick={close}>{inner}</Link> : inner}</li>;
            })}
          </ul>
        </>
      )}
    </Popover>
  );
}

export function UserMenu({ name, email, role, signOut }: { name: string; email: string; role: string; signOut: () => Promise<void> }) {
  const initials = (name || email).split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <Popover label="Account menu" button={<span className="grid size-7 place-items-center rounded-full bg-ink text-[11px] font-semibold text-surface">{initials}</span>}>
      {() => (
        <div className="p-2">
          <div className="px-2.5 py-2">
            <p className="truncate text-[13.5px] font-medium">{name || email}</p>
            <p className="truncate text-[12.5px] text-muted">{email} · {role}</p>
          </div>
          <form action={signOut}><button className="w-full rounded-lg px-2.5 py-2 text-left text-[13.5px] text-ink hover:bg-surface-2">Sign out</button></form>
        </div>
      )}
    </Popover>
  );
}
