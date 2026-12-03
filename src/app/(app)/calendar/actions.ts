"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { addActivity } from "@/db/crm";
import { audit } from "@/db/audit";
import { requireAdmin, requireStaff } from "@/services/auth";
import { formatDateTime, parseIstInput } from "@/lib/format";
import { fail, ok, type ActionState } from "@/lib/actionState";
import { APPOINTMENT_KINDS } from "@/lib/appointments";


const schema = z.object({
  clientId: z.string().uuid().optional().or(z.literal("")),
  leadId: z.string().uuid().optional().or(z.literal("")),
  title: z.string().trim().min(1, "Add a title").max(200),
  kind: z.enum(Object.keys(APPOINTMENT_KINDS) as [keyof typeof APPOINTMENT_KINDS, ...(keyof typeof APPOINTMENT_KINDS)[]]),
  startsAt: z.string().refine((v) => parseIstInput(v) !== null, "Pick a date and time"),
  durationMin: z.coerce.number().int().min(5, "At least 5 minutes").max(600, "At most 10 hours"),
  location: z.string().trim().max(300).optional(),
  assigneeId: z.string().uuid().optional().or(z.literal("")),
  notes: z.string().trim().max(2000).optional(),
});

/** Book an appointment (IST). If it's for a lead, the client comes from the lead and it's logged on the lead's timeline. */
export async function createAppointmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = schema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  const d = p.data;
  const starts = parseIstInput(d.startsAt)!, ends = new Date(starts.getTime() + d.durationMin * 60_000);
  const r = await asUser(u.userId, async (tx) => {
    let clientId = d.clientId || null;
    if (d.leadId) {
      const [l] = await tx<{ client_id: string; name: string }[]>`select client_id, name from agency.leads where id = ${d.leadId}`;
      if (!l) return { error: "Lead not found" };
      clientId = l.client_id;
    }
    if (!clientId) return { error: "Pick a client or a lead" };
    const assignee = d.assigneeId || u.userId;
    const clash = await tx<{ title: string; starts_at: Date }[]>`select title, starts_at from agency.appointments
      where assignee_id = ${assignee} and status = 'scheduled' and starts_at < ${ends} and ends_at > ${starts} limit 1`;
    const [row] = await tx<{ id: string }[]>`insert into agency.appointments
      (agency_id, client_id, lead_id, title, kind, starts_at, ends_at, location, assignee_id, notes, created_by)
      values (${u.agencyId}, ${clientId}, ${d.leadId || null}, ${d.title}, ${d.kind}, ${starts}, ${ends}, ${d.location || null}, ${assignee}, ${d.notes || null}, ${u.userId})
      returning id`;
    if (d.leadId) await addActivity(tx, { agencyId: u.agencyId, clientId, leadId: d.leadId, type: "meeting", userId: u.userId,
      body: `${APPOINTMENT_KINDS[d.kind]} booked: ${d.title} on ${formatDateTime(starts)}${d.location ? ` at ${d.location}` : ""}` });
    await audit(tx, u, "appointment.create", "appointment", row.id, { kind: d.kind, lead: d.leadId || null });
    return { id: row.id, clash: clash[0] };
  });
  if ("error" in r) return fail(r.error!);
  revalidatePath("/calendar"); if (d.leadId) revalidatePath(`/leads/${d.leadId}`);
  return ok(r.clash ? `Booked. Note: it overlaps “${r.clash.title}” (${formatDateTime(r.clash.starts_at)}) for the same person.` : "Appointment booked");
}

/** Mark completed / no-show / cancelled (or back to scheduled). Logged on the lead's timeline. */
export async function setAppointmentStatusAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const status = z.enum(["scheduled", "completed", "cancelled", "no_show"]).parse(fd.get("status"));
  await asUser(u.userId, async (tx) => {
    const [a] = await tx<{ lead_id: string | null; client_id: string; title: string; kind: keyof typeof APPOINTMENT_KINDS }[]>`
      update agency.appointments set status = ${status} where id = ${id} returning lead_id, client_id, title, kind`;
    if (!a) return;
    const label = { scheduled: "re-opened", completed: "completed", cancelled: "cancelled", no_show: "marked no-show" }[status];
    if (a.lead_id) await addActivity(tx, { agencyId: u.agencyId, clientId: a.client_id, leadId: a.lead_id, type: "meeting", userId: u.userId, body: `${APPOINTMENT_KINDS[a.kind]} ${label}: ${a.title}` });
    await audit(tx, u, "appointment.status", "appointment", id, { status });
    if (a.lead_id) revalidatePath(`/leads/${a.lead_id}`);
  });
  revalidatePath("/calendar");
}

/** Delete (Super Admin / Agency Admin only; RLS enforces the same). */
export async function deleteAppointmentAction(fd: FormData) {
  const u = await requireAdmin();
  const id = z.string().uuid().parse(fd.get("id"));
  await asUser(u.userId, async (tx) => {
    const [a] = await tx<{ lead_id: string | null }[]>`delete from agency.appointments where id = ${id} returning lead_id`;
    if (a) await audit(tx, u, "appointment.delete", "appointment", id, {});
  });
  revalidatePath("/calendar");
}
