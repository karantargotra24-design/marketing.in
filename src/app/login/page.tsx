import { redirect } from "next/navigation";
import { getSessionUser } from "@/services/auth";
import { readServerEnv } from "@/lib/env";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const env = readServerEnv();
  if (env.ok && (await getSessionUser())) redirect("/");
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
          <h2 className="font-display text-[24px] font-bold tracking-tight">Sign in</h2>
          <p className="mb-7 mt-1 text-[13.5px] text-muted">Team and client logins are created by the agency owner.</p>
          {!env.ok && (
            <p className="mb-4 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[13px]">
              Server not configured. Missing: <strong>{env.missing.join(", ")}</strong>. See docs/DEPLOYMENT.md.
            </p>
          )}
          <LoginForm next={next} disabled={!env.ok} />
        </div>
      </section>
    </main>
  );
}
