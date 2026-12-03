import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getSessionUser, portalForRole, type Portal } from "@/services/auth";
import { setupState } from "@/services/accountSetup";
import { readServerEnv } from "@/lib/env";
import { AuthShell } from "@/ui/AuthShell";
import { LoginForm } from "./LoginForm";

/** One sign-in page per portal. The server action for each portal only accepts that portal's logins. */
export async function PortalLogin({ portal, next, reset }: { portal: Portal; next?: string; reset?: string }) {
  const env = readServerEnv();
  const u = env.ok ? await getSessionUser() : null;
  if (u) redirect(portalForRole(u.role) === "client" ? "/portal" : "/dashboard");
  const setupOpen = portal === "admin" && env.ok ? (await setupState().catch(() => ({ open: false }))).open : false;
  return (
    <AuthShell title={portal === "admin" ? "ADMIN LOGIN" : "CLIENT LOGIN"}>
      {!env.ok && <p className="mb-4 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[13px]">Server not configured. Missing: <strong>{env.missing.join(", ")}</strong>.</p>}
      {reset && <p role="status" className="mb-4 rounded-lg bg-good-soft px-3 py-2 text-[13px] text-good">Password updated.</p>}
      {setupOpen && <Link href="/setup" className="mb-4 block rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px] font-medium underline">Create the Super Admin</Link>}
      <LoginForm portal={portal} next={next} disabled={!env.ok} />
      <div className="mt-5 flex items-center justify-between text-[13px]">
        <Link href="/login" aria-label="Back" className="inline-flex items-center gap-1 text-muted hover:text-ink"><ArrowLeft className="size-3.5" aria-hidden />Back</Link>
        <Link href="/forgot-password" className="text-muted underline hover:text-ink">Forgot password?</Link>
      </div>
    </AuthShell>
  );
}
