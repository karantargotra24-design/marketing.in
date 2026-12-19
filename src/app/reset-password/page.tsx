import Link from "next/link";
import { AuthShell } from "@/ui/AuthShell";
import { ResetForm } from "../login/AccountForms";

export const metadata = { title: "Reset password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthShell title="Set a new password" subtitle="All devices will be signed out.">
      {token ? <ResetForm token={token} /> : <p className="text-[13px] text-bad">This link is missing its token. Request a new one.</p>}
      <Link href="/forgot-password" className="mt-5 inline-block text-[13px] underline">Request a new link</Link>
    </AuthShell>
  );
}
