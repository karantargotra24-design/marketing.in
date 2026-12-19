import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getSessionUser, portalForRole } from "@/services/auth";
import { readServerEnv } from "@/lib/env";
import { AuthShell } from "@/ui/AuthShell";

export const metadata = { title: "Sign in" };

const OPTIONS = [
  { href: "/login/admin", label: "ADMIN LOGIN", testid: "admin-login" },
  { href: "/login/client", label: "CLIENT LOGIN", testid: "client-login" },
] as const;

export default async function LoginChoicePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const u = readServerEnv().ok ? await getSessionUser() : null;
  if (u) redirect(portalForRole(u.role) === "client" ? "/portal" : "/dashboard");
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <AuthShell>
      <nav aria-label="Sign in" className="flex flex-col gap-3">
        {OPTIONS.map((o) => (
          <Link key={o.href} href={`${o.href}${q}`} data-testid={o.testid}
            className="group flex h-16 items-center justify-between rounded-xl border border-line bg-surface px-5 font-display text-[15px] font-bold tracking-[0.08em] transition hover:border-ink hover:bg-ink hover:text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
            {o.label}
            <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
          </Link>
        ))}
      </nav>
    </AuthShell>
  );
}
