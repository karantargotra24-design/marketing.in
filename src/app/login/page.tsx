import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/services/auth";
import { setupState } from "@/services/accountSetup";
import { readServerEnv } from "@/lib/env";
import { AuthShell } from "@/ui/AuthShell";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const { next, reset } = await searchParams;
  const env = readServerEnv();
  if (env.ok && (await getSessionUser())) redirect("/");
  const setup = env.ok ? await setupState().catch(() => ({ open: false })) : { open: false };
  return (
    <AuthShell title="Sign in" subtitle="Team and client logins are created by your agency admin.">
      {!env.ok && (
        <p className="mb-4 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[13px]">
          Server not configured. Missing: <strong>{env.missing.join(", ")}</strong>. See docs/DEPLOYMENT.md.
        </p>
      )}
      {reset && <p role="status" className="mb-4 rounded-lg bg-good-soft px-3 py-2 text-[13px] text-good">Password updated. Sign in with your new password.</p>}
      {setup.open && (
        <p className="mb-4 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px]">
          First time here? <Link href="/setup" className="font-medium underline">Create the Super Admin</Link> with your setup key.
        </p>
      )}
      <LoginForm next={next} disabled={!env.ok} />
      <Link href="/forgot-password" className="mt-4 inline-block text-[13px] text-muted underline hover:text-ink">Forgot password?</Link>
    </AuthShell>
  );
}
