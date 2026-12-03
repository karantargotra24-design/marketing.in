import { asUser } from "@/db/sql";
import { requireStaff } from "@/services/auth";
import { PageHeader } from "@/ui/kit";
import { Builder } from "../Builder";
import { builderOptions } from "../data";

export const metadata = { title: "New automation" };
export default async function NewAutomation() {
  const u = await requireStaff();
  const o = await asUser(u.userId, builderOptions);
  return (
    <>
      <PageHeader back={{ href: "/automations", label: "Automations" }} title="New automation" />
      <Builder {...o} initial={{ name: "", description: "", clientId: null, trigger: "lead.created", conditions: [], actions: [{ type: "assign_owner", mode: "round_robin" }], enabled: true }} />
    </>
  );
}
