import { Lock } from "lucide-react";
import type { Access, ModuleKey } from "@/lib/entitlements";
import { MODULES } from "@/lib/entitlements";
import { formatDate } from "@/lib/format";
import { Card, EmptyState } from "./kit";

/** Shown instead of a module the client's plan doesn't include. The server has already refused the data; this only explains why. */
export function FeatureLocked({ feature, access }: { feature: ModuleKey; access: Access }) {
  const why = access.state === "suspended" ? "Your account is paused. Please contact your agency."
    : access.state === "expired" || access.state === "no_plan" ? "Your subscription needs attention. Open Billing to renew, or contact your agency."
    : `${MODULES[feature].label} isn't part of your current plan${access.planName ? ` (${access.planName})` : ""}. Ask your agency about upgrading.`;
  return <Card><EmptyState icon={<Lock className="size-5" />} title={`${MODULES[feature].label} is locked`} description={why}
    action={access.state === "expired" || access.state === "no_plan" ? <a href="/portal/billing" className="underline">Go to billing</a> : undefined} /></Card>;
}

/** Trial / grace / expiry notice at the top of the client portal. */
export function AccessBanner({ access }: { access: Access }) {
  const msg = access.state === "trial" ? `You're on a free trial${access.until ? ` until ${formatDate(access.until)}` : ""}.`
    : access.state === "grace" ? "Your renewal payment is overdue. Please pay to avoid losing access."
    : access.state === "expired" ? "Your subscription has ended. Some features are paused until you renew; your data is safe."
    : access.state === "no_plan" ? "Your subscription isn't active yet. Complete payment in Billing to unlock your portal."
    : access.state === "suspended" ? "Your account is paused. Please contact your agency." : null;
  if (!msg) return null;
  const tone = access.state === "trial" ? "border-info/30 bg-info-soft text-ink" : "border-warn/30 bg-warn-soft text-ink";
  return <div role="status" className={`no-print mb-4 rounded-xl border px-4 py-3 text-[13px] ${tone}`}>{msg} {access.state !== "trial" && access.state !== "suspended" && <a href="/portal/billing" className="font-medium underline">Billing</a>}</div>;
}
