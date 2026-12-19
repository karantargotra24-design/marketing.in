import "server-only";
import { OID, type Tx } from "./sql";
import { PIPELINES, type PipelineTemplate } from "@/services/pipelines";
import { scoreLead } from "@/services/scoring";

export type Client = {
  id: string; name: string; industry: string | null; city: string | null; status: string; website: string | null;
  phone: string | null; monthly_budget: number | null; notes: string | null; pipeline_template: PipelineTemplate;
  custom_fields: CustomField[]; created_at: Date;
};
export type CustomField = { key: string; label: string; type: "text" | "number" | "select" | "date"; options?: string[] };
export type Stage = { id: string; client_id: string; key: string; label: string; position: number; kind: "open" | "won" | "lost" };
export type Lead = {
  id: string; client_id: string; client_name: string; stage_id: string | null; stage_key: string | null; stage_label: string | null;
  stage_kind: "open" | "won" | "lost" | null; owner_id: string | null; owner_name: string | null; name: string; phone: string | null;
  email: string | null; city: string | null; source: string; interest: string | null; budget: number | null; value: number | null;
  tags: string[]; custom: Record<string, string>; score: number; score_reasons: { label: string; points: number }[];
  next_follow_up_at: Date | null; last_contacted_at: Date | null; lost_reason: string | null; created_at: Date; updated_at: Date;
};
export type Activity = { id: string; type: string; body: string; actor_type: string; actor_name: string | null; created_at: Date };
export type Task = {
  id: string; title: string; due_at: Date | null; status: "open" | "done"; priority: string; client_id: string | null;
  client_name: string | null; lead_id: string | null; lead_name: string | null; assignee_id: string | null; assignee_name: string | null;
};
export type Staff = { id: string; full_name: string; email: string | null; role: string; active: boolean };

const CLIENT_COLS = "id, name, industry, city, status, website, phone, monthly_budget, notes, pipeline_template, custom_fields, created_at";

// ---------- clients ----------
export async function listClients(tx: Tx) {
  return tx.unsafe<(Client & { lead_count: number; open_leads: number })[]>(`
    select ${CLIENT_COLS.split(", ").map((c) => "c." + c).join(", ")},
      (select count(*) from agency.leads l where l.client_id = c.id) as lead_count,
      (select count(*) from agency.leads l join agency.pipeline_stages s on s.id = l.stage_id where l.client_id = c.id and s.kind = 'open') as open_leads
    from agency.clients c order by c.status = 'archived', c.name`);
}

export async function getClient(tx: Tx, id: string) {
  const [c] = await tx.unsafe<Client[]>(`select ${CLIENT_COLS} from agency.clients where id = $1`, [id]);
  return c ?? null;
}

export async function insertClient(tx: Tx, agencyId: string, c: {
  name: string; industry: string | null; city: string | null; website: string | null; phone: string | null;
  monthly_budget: number | null; pipeline_template: PipelineTemplate;
}) {
  const [row] = await tx<{ id: string }[]>`
    insert into agency.clients (agency_id, name, industry, city, website, phone, monthly_budget, pipeline_template)
    values (${agencyId}, ${c.name}, ${c.industry}, ${c.city}, ${c.website}, ${c.phone}, ${c.monthly_budget}, ${c.pipeline_template})
    returning id`;
  const stages = PIPELINES[c.pipeline_template].stages;
  for (const [i, s] of stages.entries()) {
    await tx`insert into agency.pipeline_stages (agency_id, client_id, key, label, position, kind)
             values (${agencyId}, ${row.id}, ${s.key}, ${s.label}, ${i}, ${s.kind})`;
  }
  return row.id;
}

export async function updateClient(tx: Tx, id: string, c: Partial<Pick<Client, "name" | "industry" | "city" | "status" | "website" | "phone" | "monthly_budget" | "notes">>) {
  await tx`update agency.clients set ${tx(c as Record<string, unknown>)} where id = ${id}`;
}

export async function setCustomFields(tx: Tx, id: string, fields: CustomField[]) {
  await tx`update agency.clients set custom_fields = ${tx.json(fields as never)} where id = ${id}`;
}

export async function listStages(tx: Tx, clientId?: string) {
  return clientId
    ? tx<Stage[]>`select id, client_id, key, label, position, kind from agency.pipeline_stages where client_id = ${clientId} order by position`
    : tx<Stage[]>`select id, client_id, key, label, position, kind from agency.pipeline_stages order by client_id, position`;
}

// ---------- team ----------
export async function listStaff(tx: Tx) {
  return tx<Staff[]>`select id, full_name, email, role, active from agency.profiles where role in ('owner','admin','member') order by full_name`;
}

// ---------- leads ----------
const LEAD_SELECT = `
  select l.id, l.client_id, c.name as client_name, l.stage_id, s.key as stage_key, s.label as stage_label, s.kind as stage_kind,
         l.owner_id, p.full_name as owner_name, l.name, l.phone, l.email, l.city, l.source, l.interest, l.budget, l.value,
         l.tags, l.custom, l.score, l.score_reasons, l.next_follow_up_at, l.last_contacted_at, l.lost_reason, l.created_at, l.updated_at
    from agency.leads l
    join agency.clients c on c.id = l.client_id
    left join agency.pipeline_stages s on s.id = l.stage_id
    left join agency.profiles p on p.id = l.owner_id`;

export type LeadFilter = { clientId?: string; stageId?: string; ownerId?: string; source?: string; grade?: string; q?: string; due?: string; limit?: number };

export async function listLeads(tx: Tx, f: LeadFilter = {}) {
  const where: string[] = []; const args: unknown[] = [];
  const p = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (f.clientId) where.push(`l.client_id = ${p(f.clientId)}`);
  if (f.stageId) where.push(`l.stage_id = ${p(f.stageId)}`);
  if (f.ownerId === "none") where.push(`l.owner_id is null`); else if (f.ownerId) where.push(`l.owner_id = ${p(f.ownerId)}`);
  if (f.source) where.push(`l.source = ${p(f.source)}`);
  if (f.grade === "hot") where.push(`l.score >= 70`);
  if (f.grade === "warm") where.push(`l.score >= 40 and l.score < 70`);
  if (f.grade === "cold") where.push(`l.score < 40`);
  if (f.due === "overdue") where.push(`l.next_follow_up_at < now()`);
  if (f.due === "today") where.push(`l.next_follow_up_at < date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' + interval '1 day'`);
  if (f.q) { const q = p(`%${f.q.replace(/[%_]/g, "")}%`); where.push(`(l.name ilike ${q} or l.phone ilike ${q} or l.email ilike ${q} or l.interest ilike ${q})`); }
  const sql = `${LEAD_SELECT} ${where.length ? "where " + where.join(" and ") : ""} order by l.created_at desc limit ${Math.min(f.limit ?? 300, 2000)}`;
  return tx.unsafe<Lead[]>(sql, args as never[]);
}

export async function getLead(tx: Tx, id: string) {
  const [l] = await tx.unsafe<Lead[]>(`${LEAD_SELECT} where l.id = $1`, [id]);
  return l ?? null;
}

export type NewLead = {
  clientId: string; name: string; phone: string | null; email: string | null; city: string | null; source: string;
  interest: string | null; budget: number | null; value?: number | null; ownerId: string | null; stageKey?: string | null;
  tags?: string[]; custom?: Record<string, string>;
};

export async function insertLead(tx: Tx, agencyId: string, l: NewLead) {
  const stages = await listStages(tx, l.clientId);
  const stage = stages.find((s) => s.key === l.stageKey) ?? stages[0] ?? null;
  const [row] = await tx<{ id: string }[]>`
    insert into agency.leads (agency_id, client_id, stage_id, owner_id, name, phone, email, city, source, interest, budget, value, tags, custom)
    values (${agencyId}, ${l.clientId}, ${stage?.id ?? null}, ${l.ownerId}, ${l.name}, ${l.phone}, ${l.email}, ${l.city}, ${l.source},
            ${l.interest}, ${l.budget}, ${l.value ?? null}, ${l.tags ?? []}, ${tx.json((l.custom ?? {}) as never)})
    returning id`;
  await rescoreLead(tx, row.id);
  return row.id;
}

export async function updateLead(tx: Tx, id: string, patch: Record<string, unknown>) {
  if (Object.keys(patch).length === 0) return;
  if ("custom" in patch) patch.custom = tx.json(patch.custom as never);
  await tx`update agency.leads set ${tx(patch)} where id = ${id}`;
}

export async function deleteLead(tx: Tx, id: string) {
  await tx`delete from agency.leads where id = ${id}`;
}

/** Recomputes the explainable score from the lead, its stage, activity and calls. */
export async function rescoreLead(tx: Tx, id: string) {
  const [l] = await tx<{ source: string; phone: string | null; email: string | null; budget: number | null; interest: string | null;
    created_at: Date; last_contacted_at: Date | null; kind: "open" | "won" | "lost" | null; position: number | null; stage_count: number;
    engagements: number; outcomes: string[] | null; custom: Record<string, unknown> | null; tags: string[] | null }[]>`
    select l.source, l.custom, l.tags, l.phone, l.email, l.budget, l.interest, l.created_at, l.last_contacted_at, s.kind, s.position,
      (select count(*) from agency.pipeline_stages x where x.client_id = l.client_id)::int as stage_count,
      (select count(*) from agency.activities a where a.lead_id = l.id and a.type in ('call','whatsapp','email','meeting'))::int as engagements,
      (select array_agg(c.outcome) from agency.calls c where c.lead_id = l.id and c.outcome is not null) as outcomes
    from agency.leads l left join agency.pipeline_stages s on s.id = l.stage_id where l.id = ${id}`;
  if (!l) return null;
  const r = scoreLead({
    source: l.source, phone: l.phone, email: l.email, budget: l.budget, interest: l.interest, createdAt: l.created_at,
    lastContactedAt: l.last_contacted_at, stageKind: l.kind, stagePosition: l.position, stageCount: l.stage_count,
    engagements: l.engagements, callOutcomes: l.outcomes ?? [], custom: l.custom, tags: l.tags,
  });
  await tx`update agency.leads set score = ${r.score}, score_reasons = ${tx.json(r.reasons as never)} where id = ${id}`;
  return r;
}

export async function listActivities(tx: Tx, leadId: string) {
  return tx<Activity[]>`
    select a.id, a.type, a.body, a.actor_type, p.full_name as actor_name, a.created_at
      from agency.activities a left join agency.profiles p on p.id = a.actor_user_id
     where a.lead_id = ${leadId} order by a.created_at desc limit 200`;
}

export async function addActivity(tx: Tx, a: { agencyId: string; clientId: string; leadId: string; type: string; body: string; actorType?: string; userId?: string | null }) {
  await tx`insert into agency.activities (agency_id, client_id, lead_id, type, body, actor_type, actor_user_id)
           values (${a.agencyId}, ${a.clientId}, ${a.leadId}, ${a.type}, ${a.body.slice(0, 4000)}, ${a.actorType ?? "user"}, ${a.userId ?? null})`;
}

// ---------- calls ----------
export type Call = { id: string; direction: string; handled_by: string; status: string; outcome: string | null; duration_sec: number | null;
  summary: string | null; created_at: Date; lead_id: string | null; lead_name: string | null; client_name: string; voice_agent_name: string | null; user_name: string | null };

export async function listCalls(tx: Tx, f: { leadId?: string; clientId?: string; limit?: number } = {}) {
  return tx<Call[]>`
    select c.id, c.direction, c.handled_by, c.status, c.outcome, c.duration_sec, c.summary, c.created_at, c.lead_id,
           l.name as lead_name, cl.name as client_name, v.name as voice_agent_name, p.full_name as user_name
      from agency.calls c join agency.clients cl on cl.id = c.client_id
      left join agency.leads l on l.id = c.lead_id left join agency.voice_agents v on v.id = c.voice_agent_id
      left join agency.profiles p on p.id = c.user_id
     where (${f.leadId ?? null}::uuid is null or c.lead_id = ${f.leadId ?? null})
       and (${f.clientId ?? null}::uuid is null or c.client_id = ${f.clientId ?? null})
     order by c.created_at desc limit ${f.limit ?? 100}`;
}

// ---------- tasks ----------
const TASK_SELECT = `
  select t.id, t.title, t.due_at, t.status, t.priority, t.client_id, c.name as client_name, t.lead_id, l.name as lead_name,
         t.assignee_id, p.full_name as assignee_name
    from agency.tasks t left join agency.clients c on c.id = t.client_id left join agency.leads l on l.id = t.lead_id
    left join agency.profiles p on p.id = t.assignee_id`;

export async function listTasks(tx: Tx, f: { status?: "open" | "done"; assigneeId?: string; leadId?: string; limit?: number } = {}) {
  const where: string[] = []; const args: unknown[] = [];
  const p = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (f.status) where.push(`t.status = ${p(f.status)}`);
  if (f.assigneeId) where.push(`t.assignee_id = ${p(f.assigneeId)}`);
  if (f.leadId) where.push(`t.lead_id = ${p(f.leadId)}`);
  return tx.unsafe<Task[]>(`${TASK_SELECT} ${where.length ? "where " + where.join(" and ") : ""}
    order by t.status, t.due_at nulls last, t.created_at desc limit ${f.limit ?? 300}`, args as never[]);
}

export async function insertTask(tx: Tx, t: { agencyId: string; clientId: string | null; leadId: string | null; title: string; dueAt: Date | null;
  assigneeId: string | null; priority: string; createdBy: string | null }) {
  const [r] = await tx<{ id: string }[]>`
    insert into agency.tasks (agency_id, client_id, lead_id, title, due_at, assignee_id, priority, created_by)
    values (${t.agencyId}, ${t.clientId}, ${t.leadId}, ${t.title}, ${t.dueAt}, ${t.assigneeId}, ${t.priority}, ${t.createdBy}) returning id`;
  return r.id;
}

// ---------- notifications ----------
/** Everything the app shell shows, in ONE statement (one network round trip): the bell's notifications, the
 *  open-task badge and how many of the default AI agents exist (so the owner's shell only seeds them when missing). */
export async function shellData(tx: Tx, userId: string, agencyId: string, agentKeys: string[]) {
  const [r] = await tx<{ agents: number; open_tasks: number; notifs: { id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }[] }[]>`
    select (select count(*)::int from agency.ai_agents where agency_id = ${tx.typed(agencyId, OID.uuid)} and key = any(${tx.typed(agentKeys, OID.textArray)})) as agents,
           (select count(*)::int from agency.tasks where status = 'open' and due_at < now() + interval '1 day') as open_tasks,
           coalesce((select json_agg(n order by n.created_at desc) from (
             select id, title, body, link, read_at, created_at from agency.notifications where user_id = ${tx.typed(userId, OID.uuid)} order by created_at desc limit 30) n), '[]'::json) as notifs`;
  return r;
}

/** Duplicate guard: an existing lead of the same client with the same phone (last 10 digits) or email. */
export async function findExistingLead(tx: Tx, clientId: string, phone: string | null, email: string | null) {
  const last10 = (phone ?? "").replace(/\D/g, "").slice(-10);
  if (last10.length < 10 && !email) return null;
  const [l] = await tx<{ id: string; name: string }[]>`
    select id, name from agency.leads where client_id = ${clientId}
      and ((${last10.length === 10} and right(regexp_replace(coalesce(phone,''), '\\D', '', 'g'), 10) = ${last10})
        or (${email ?? null}::text is not null and lower(email) = lower(${email ?? null})))
    order by created_at desc limit 1`;
  return l ?? null;
}
