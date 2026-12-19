import { notFound } from "next/navigation";
import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import type { Action, Condition, Trigger } from "@/services/automationRules";
import { LinkButton, Notice, PageHeader } from "@/ui/kit";
import { ConfirmSubmit } from "@/ui/forms";
import { Builder } from "../Builder";
import { builderOptions } from "../data";
import { deleteAutomationAction } from "../actions";

export default async function EditAutomation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const u = await requireStaff();
  const { id } = await params;
  const { saved } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await asUser(u.userId, async (tx) => {
    const [a] = await tx<{ name: string; description: string | null; client_id: string | null; trigger: Trigger; conditions: Condition[]; actions: Action[]; enabled: boolean }[]>`
      select name, description, client_id, trigger, conditions, actions, enabled from agency.automations where id = ${id}`;
    return a ? { a, o: await builderOptions(tx) } : null;
  });
  if (!d) notFound();
  return (
    <>
      <PageHeader back={{ href: "/automations", label: "Automations" }} title={d.a.name}
        actions={<><LinkButton href={`/automations/runs?automation=${id}`}>Run log</LinkButton><form action={deleteAutomationAction}><input type="hidden" name="id" value={id} /><ConfirmSubmit size="md" message="Delete this automation and its run history?">Delete</ConfirmSubmit></form></>} />
      {saved && <div className="mb-4"><Notice tone="good">Automation created.</Notice></div>}
      <Builder {...d.o} initial={{ id, name: d.a.name, description: d.a.description ?? "", clientId: d.a.client_id, trigger: d.a.trigger, conditions: d.a.conditions, actions: d.a.actions, enabled: d.a.enabled }} />
    </>
  );
}
