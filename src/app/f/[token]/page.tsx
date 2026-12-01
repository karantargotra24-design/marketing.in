import { notFound } from "next/navigation";
import { asSystem } from "@/db/sql";
import { formStamp } from "@/lib/formGuard";
import type { FormField } from "@/lib/leadForms";
import { PublicForm } from "./PublicForm";

export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }) {
  const f = await load((await params).token);
  return { title: f ? (f.headline || f.client_name) : "Form not available" };
}

async function load(token: string) {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  const [f] = await asSystem((tx) => tx<{ headline: string | null; intro: string | null; fields: FormField[]; button_label: string; ask_whatsapp_consent: boolean;
    ask_call_consent: boolean; client_name: string }[]>`
    select f.headline, f.intro, f.fields, f.button_label, f.ask_whatsapp_consent, f.ask_call_consent, c.name as client_name
      from agency.lead_forms f join agency.clients c on c.id = f.client_id where f.token = ${token} and f.active and c.status <> 'archived'`);
  return f ?? null;
}

/** Public hosted lead form / landing page. Reveals only the form's own texts and the client's name. */
export default async function PublicFormPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ embed?: string }> }) {
  const { token } = await params;
  const f = await load(token);
  if (!f) notFound();
  const embed = (await searchParams).embed === "1";
  return (
    <main className={embed ? "p-4" : "mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-10"}>
      <div className={embed ? "" : "rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow)] sm:p-8"}>
        <p className="text-[12.5px] font-medium uppercase tracking-[0.06em] text-accent">{f.client_name}</p>
        {f.headline && <h1 className="mt-1 font-display text-[24px] font-bold leading-tight tracking-[-0.01em]">{f.headline}</h1>}
        {f.intro && <p className="mt-2 whitespace-pre-line text-[14.5px] text-muted">{f.intro}</p>}
        <div className="mt-5"><PublicForm token={token} stamp={formStamp(token)} fields={f.fields} button={f.button_label} askWhatsapp={f.ask_whatsapp_consent} askCall={f.ask_call_consent} clientName={f.client_name} /></div>
      </div>
    </main>
  );
}
