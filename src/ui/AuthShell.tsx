import type { ReactNode } from "react";

/** Branded two-column layout shared by sign-in, first-owner setup, password change and reset. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_520px]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#0a0a0a] p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-[#e10600] font-display text-[15px] font-bold">S</span>
          <span className="font-display text-[15px] font-bold tracking-tight">ScapeMedia</span>
        </div>
        <div className="max-w-md">
          <h1 className="font-display text-[40px] font-bold leading-[1.05] tracking-[-0.02em]">Every lead, campaign and follow-up in <span className="text-[#ff3b30]">one place</span>.</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-[#a3a3a3]">CRM, AI agents, ad performance and automation for the agency team and every client workspace.</p>
        </div>
        <p className="text-[12px] text-[#737373]">Growth OS · Jammu, India</p>
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="grid size-8 place-items-center rounded-lg bg-[#e10600] font-display text-[15px] font-bold text-white">S</span>
            <span className="font-display text-[15px] font-bold tracking-tight">ScapeMedia Growth OS</span>
          </div>
          <h2 className="font-display text-[24px] font-bold tracking-tight">{title}</h2>
          {subtitle && <p className="mb-7 mt-1 text-[13.5px] text-muted">{subtitle}</p>}
          {children}
        </div>
      </section>
    </main>
  );
}

export function FormMessage({ state }: { state: { error?: string; message?: string } | null }) {
  if (state?.error) return <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{state.error}</p>;
  if (state?.message) return <p role="status" className="rounded-lg bg-good-soft px-3 py-2 text-[13px] text-good">{state.message}</p>;
  return null;
}
