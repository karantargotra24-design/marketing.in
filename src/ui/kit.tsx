import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const BTN: Record<Variant, string> = {
  primary: "bg-ink text-surface hover:opacity-90",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-surface-2",
  ghost: "text-muted hover:bg-surface-2 hover:text-ink",
  danger: "border border-line-strong bg-surface text-bad hover:bg-bad-soft",
};
export const btn = (v: Variant = "secondary", size: "sm" | "md" = "md") =>
  cx("inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap",
    size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-[38px] px-3.5 text-sm", BTN[v]);

export function Button({ variant = "secondary", size = "md", className, ...p }: ComponentProps<"button"> & { variant?: Variant; size?: "sm" | "md" }) {
  return <button {...p} className={cx(btn(variant, size), className)} />;
}
export function LinkButton({ variant = "secondary", size = "md", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: "sm" | "md" }) {
  return <Link {...p} className={cx(btn(variant, size), className)} />;
}

export function Card({ className, ...p }: ComponentProps<"section">) {
  return <section {...p} className={cx("rounded-xl border border-line bg-surface shadow-[var(--shadow)]", className)} />;
}
export function CardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
      <div className="min-w-0">
        <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-[12.5px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <Link href={back.href} className="mb-1.5 inline-block text-[13px] text-muted hover:text-ink">← {back.label}</Link>}
        <h1 className="font-display text-[22px] font-bold tracking-[-0.01em] text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[13.5px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

type Tone = "neutral" | "good" | "warn" | "bad" | "info" | "accent";
const TONE: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted", good: "bg-good-soft text-good", warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad", info: "bg-info-soft text-info", accent: "bg-accent-soft text-accent",
};
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex h-[22px] items-center gap-1 rounded-md px-2 text-[12px] font-medium whitespace-nowrap", TONE[tone], className)}>{children}</span>;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("flex flex-col gap-1.5", className)}>
      <span className="text-[13px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-muted">{hint}</span>}
    </label>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 grid size-10 place-items-center rounded-full bg-surface-2 text-muted">{icon}</div>}
      <p className="text-[14px] font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, href }: { label: string; value: ReactNode; sub?: ReactNode; href?: string }) {
  const body = (
    <>
      <p className="text-[12.5px] text-muted">{label}</p>
      <p className="num mt-1.5 font-display text-[26px] font-bold leading-none tracking-[-0.02em] text-ink">{value}</p>
      {sub && <p className="mt-2 text-[12px] text-muted">{sub}</p>}
    </>
  );
  const cls = "rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow)]";
  return href ? <Link href={href} className={cx(cls, "transition-colors hover:border-line-strong")}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "bad" | "good"; children: ReactNode }) {
  const t = { info: "border-info/30 bg-info-soft text-ink", warn: "border-warn/30 bg-warn-soft text-ink", bad: "border-bad/30 bg-bad-soft text-bad", good: "border-good/30 bg-good-soft text-ink" }[tone];
  return <div role={tone === "bad" ? "alert" : undefined} className={cx("rounded-lg border px-3.5 py-2.5 text-[13px]", t)}>{children}</div>;
}

export function Avatar({ name, size = 28 }: { name: string | null | undefined; size?: number }) {
  const initials = (name || "?").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return <span style={{ width: size, height: size, fontSize: size * 0.38 }} className="inline-grid shrink-0 place-items-center rounded-full bg-surface-2 font-semibold text-muted ring-1 ring-line">{initials}</span>;
}

export function ScoreBadge({ score }: { score: number }) {
  const g = score >= 70 ? { t: "Hot", tone: "bad" as Tone } : score >= 40 ? { t: "Warm", tone: "warn" as Tone } : { t: "Cold", tone: "neutral" as Tone };
  return <Badge tone={g.tone}><span className="num font-semibold">{score}</span><span className="opacity-80">· {g.t}</span></Badge>;
}

export function StageBadge({ label, kind }: { label: string | null; kind: string | null }) {
  if (!label) return <Badge>No stage</Badge>;
  return <Badge tone={kind === "won" ? "good" : kind === "lost" ? "neutral" : "info"}>{label}</Badge>;
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string; count?: number }[]; active: string }) {
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {items.map((t) => (
        <Link key={t.key} href={t.href} className={cx("-mb-px border-b-2 px-3 pb-2.5 pt-1 text-[13.5px] whitespace-nowrap",
          active === t.key ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink")}>
          {t.label}{t.count != null && <span className="num ml-1.5 text-faint">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export const SOURCE_LABELS: Record<string, string> = {
  meta_ads: "Meta Ads", google_ads: "Google Ads", website: "Website", whatsapp: "WhatsApp", walk_in: "Walk-in", referral: "Referral",
  marketplace: "Marketplace", phone_call: "Phone call", instagram: "Instagram", other: "Other",
};
