import Link from "next/link";
import { requireUserAllowingPasswordChange } from "@/services/auth";
import { AuthShell } from "@/ui/AuthShell";
import { ChangePasswordForm } from "../login/AccountForms";

export const metadata = { title: "Set your password" };

export default async function ChangePasswordPage() {
  const u = await requireUserAllowingPasswordChange();
  return (
    <AuthShell title={u.mustChangePassword ? "Set your own password" : "Change password"}
      subtitle={u.mustChangePassword ? `Welcome, ${u.fullName || u.email}. Your login was created with a temporary password: replace it before you continue.` : "Other devices are signed out when you change it."}>
      <ChangePasswordForm forced={u.mustChangePassword} />
      {!u.mustChangePassword && <Link href="/settings?tab=account" className="mt-4 inline-block text-[13px] underline">Back</Link>}
    </AuthShell>
  );
}
