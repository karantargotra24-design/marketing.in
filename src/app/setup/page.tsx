import Link from "next/link";
import { readServerEnv } from "@/lib/env";
import { setupState } from "@/services/accountSetup";
import { AuthShell } from "@/ui/AuthShell";
import { SetupForm } from "../login/AccountForms";

export const metadata = { title: "First-time setup" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const env = readServerEnv();
  if (!env.ok) return <AuthShell title="Setup unavailable" subtitle={`Server not configured. Missing: ${env.missing.join(", ")}.`}><Link href="/login" className="text-[13px] underline">Back to sign in</Link></AuthShell>;
  const s = await setupState();
  if (!s.open) return (
    <AuthShell title={s.reason === "locked" ? "Setup complete" : "Setup is disabled"}
      subtitle={s.reason === "locked" ? "This workspace already has a Super Admin. Setup is locked for good." : "To create the first Super Admin, set a one-time SETUP_TOKEN (24+ characters) in hPanel → Node.js → Environment variables, then reload this page."}>
      <Link href="/login" className="text-[13px] font-medium underline">Go to sign in</Link>
    </AuthShell>
  );
  return (
    <AuthShell title="Create the Super Admin" subtitle="One-time setup. You need the setup key from the server's SETUP_TOKEN. After this, setup locks and new logins are created from Settings → Team.">
      <SetupForm />
    </AuthShell>
  );
}
