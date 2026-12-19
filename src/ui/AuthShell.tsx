import type { ReactNode } from "react";

const Mark = ({ className = "" }: { className?: string }) => (
  <span className={`grid size-8 place-items-center rounded-lg bg-[#e10600] font-display text-[15px] font-bold text-white ${className}`}>S</span>
);

/** Branded two-column layout shared by sign-in, first-owner setup, password change and reset. */
export function AuthShell({ title, subtitle, children }: { title?: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_520px]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#0a0a0a] p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <Mark />
          <span className="font-display text-[15px] font-bold tracking-tight">ScapeMedia</span>
        </div>
        <p className="font-display text-[64px] font-bold leading-none tracking-[-0.03em]">Scape<span className="text-[#ff3b30]">Media</span></p>
        <p className="text-[12px] tracking-wide text-[#737373]">GROWTH OS</p>
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-2.5 lg:hidden">
            <Mark />
            <span className="font-display text-[15px] font-bold tracking-tight">ScapeMedia</span>
          </div>
          {title && <h2 className={`font-display text-[24px] font-bold ${title === title.toUpperCase() ? "tracking-[0.06em]" : "tracking-tight"}`}>{title}</h2>}
          {subtitle ? <p className="mb-7 mt-1 text-[13.5px] text-muted">{subtitle}</p> : title ? <div className="mb-7" /> : null}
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
