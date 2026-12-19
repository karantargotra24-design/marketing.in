import { asUser } from "@/db/sql";
import { isAdmin, requireStaff } from "@/services/auth";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader } from "@/ui/kit";
import { FormModal, type FormRow } from "./FormBuilder";
import { deleteLeadFormAction, setLeadFormActiveAction } from "./actions";

export const metadata = { title: "Lead forms" };

/** Hosted lead forms per client: public link, embed code, submissions, on/off. Staff only (RLS). */
export default async function FormsPage() {
  const u = await requireStaff();
  const d = await asUser(u.userId, async (tx) => ({
    forms: await tx<(FormRow & { token: string; active: boolean; submissions: number; client_name: string; updated_at: Date })[]>`
      select f.id, f.client_id, f.name, f.headline, f.intro, f.button_label, f.thank_you, f.source, f.ask_whatsapp_consent, f.ask_call_consent, f.fields,
             f.token, f.active, f.submissions, f.updated_at, c.name as client_name
        from agency.lead_forms f join agency.clients c on c.id = f.client_id order by f.updated_at desc`,
    clients: await tx<{ id: string; name: string }[]>`select id, name from agency.clients where status <> 'archived' order by name`,
  }));
  const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const admin = isAdmin(u);
  return (
    <>
      <PageHeader title="Lead forms" description="Hosted forms and landing pages for each client. Submissions become leads instantly: de-duplicated, scored, assigned and passed to automations."
        actions={<FormModal clients={d.clients} />} />
      {d.forms.length === 0 ? (
        <Card><EmptyState title="No forms yet" description="Create a form for a client, then use its link in ads, Instagram bio, Google Business Profile or embed it on their website." /></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {d.forms.map((f) => {
            const url = `${appUrl}/f/${f.token}`;
            return (
              <Card key={f.id} className="flex flex-col gap-2 p-4" data-form={f.id}>
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-semibold">{f.name}</p><p className="text-[12.5px] text-muted">{f.client_name} · {f.fields.length} fields · updated {formatDateTime(f.updated_at)}</p></div>
                  <Badge tone={f.active ? "good" : "neutral"}>{f.active ? "Live" : "Off"}</Badge>
                </div>
                <p className="text-[13px]"><span className="num font-semibold">{f.submissions}</span> <span className="text-muted">submissions</span></p>
                <div className="text-[12.5px]"><span className="text-faint">Link </span><a href={url} target="_blank" rel="noopener noreferrer" className="break-all underline">{url}</a></div>
                <details className="text-[12.5px]"><summary className="cursor-pointer text-muted">Embed on a website</summary>
                  <code className="mt-1 block break-all rounded bg-surface-2 p-2 text-[11.5px]">{`<iframe src="${url}?embed=1" style="width:100%;min-height:640px;border:0" title="${f.name.replace(/"/g, "")}"></iframe>`}</code></details>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-[12.5px]">
                  <FormModal clients={d.clients} form={f} />
                  <form action={setLeadFormActiveAction}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="active" value={f.active ? "0" : "1"} />
                    <button className="text-muted underline hover:text-ink">{f.active ? "Turn off" : "Turn on"}</button></form>
                  {admin && <form action={deleteLeadFormAction}><input type="hidden" name="id" value={f.id} /><button className="text-faint underline hover:text-bad">Delete</button></form>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
