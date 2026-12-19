import Link from "next/link";
import { resetByEmailAvailable } from "@/services/accountSetup";
import { AuthShell } from "@/ui/AuthShell";
import { ForgotForm } from "../login/AccountForms";

export const metadata = { title: "Forgot password" };
export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  const available = resetByEmailAvailable();
  return (
    <AuthShell title="Forgot password" subtitle={available ? "Enter your login email. We'll send a single-use reset link." : "Email reset isn't set up on this server yet."}>
      {available ? <ForgotForm /> : <p className="rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-[13px]">Ask your agency admin (Settings → Team → Reset password) to give you a temporary password. You&apos;ll set your own at the next sign-in.</p>}
      <Link href="/login" className="mt-5 inline-block text-[13px] font-medium underline">Back to sign in</Link>
    </AuthShell>
  );
}
