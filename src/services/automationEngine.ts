import "server-only";
import { asSystem, type Tx } from "@/db/sql";
import { featureBlock } from "@/services/entitlements";
import { addActivity, rescoreLead, insertTask } from "@/db/crm";
import { matches, pickRoundRobin, type Action, type Condition, type Facts, type Trigger } from "./automationRules";
import { sendWebhook } from "@/integrations/channels";
import { sendEmail, sendWhatsApp } from "./messaging";
import { qualifyLeadWithAi } from "./aiService";

export type AutomationEvent = {
  agencyId: string; trigger: Trigger; leadId?: string; taskId?: string; callOutcome?: string | null; depth?: number;
};
type Step = { action: string; status: "ok" | "failed" | "skipped"; detail: string };

type LeadFacts = {
  id: string; client_id: string; name: string; phone: string | null; email: string | null; source: string; city: string | null;
  budget: number | null; interest: string | null; tags: string[]; score: number; owner_id: string | null; stage_key: string | null;
  last_contacted_at: Date | null; created_at: Date;
};

async function loadLead(tx: Tx, agencyId: string, leadId: string) {
  const [l] = await tx<LeadFacts[]>`
    select l.id, l.client_id, l.name, l.phone, l.email, l.source, l.city, l.budget, l.interest, l.tags, l.score, l.owner_id,
           s.key as stage_key, l.last_contacted_at, l.created_at
      from agency.leads l left join agency.pipeline_stages s on s.id = l.stage_id
     where l.id = ${leadId} and l.agency_id = ${agencyId}`;
  return l ?? null;
}

function factsOf(l: LeadFacts, callOutcome?: string | null): Partial<Facts> {
  const last = l.last_contacted_at ?? l.created_at;
  return {
    source: l.source, stage: l.stage_key, score: l.score, city: l.city, budget: l.budget, interest: l.interest, tags: l.tags,
    has_owner: Boolean(l.owner_id), call_outcome: callOutcome ?? null, idle_days: Math.floor((Date.now() - new Date(last).getTime()) / 864e5),
  };
}

/**
 * Runs every enabled automation that matches the event. Each automation runs in its own transaction
 * and writes one row to automation_runs with a per-step log, so one failure never blocks the others.
 * Chained events (e.g. set_stage → lead.stage_changed) are followed up to 3 levels deep.
 */
export async function runAutomations(ev: AutomationEvent): Promise<{ ran: number }> {
  const depth = ev.depth ?? 0;
  if (depth > 3) return { ran: 0 };
  const autos = await asSystem((tx) => tx<{ id: string; client_id: string | null; conditions: Condition[]; actions: Action[] }[]>`
    select id, client_id, conditions, actions from agency.automations
     where agency_id = ${ev.agencyId} and enabled and trigger = ${ev.trigger} order by created_at`);
  let ran = 0;
  const followUps: AutomationEvent[] = [];

  for (const a of autos) {
    const started = Date.now();
    const steps: Step[] = [];
    let status: "success" | "partial" | "failed" | "skipped" = "success";
    let error: string | null = null;
    try {
      await asSystem(async (tx) => {
        const lead = ev.leadId ? await loadLead(tx, ev.agencyId, ev.leadId) : null;
        if (ev.leadId && !lead) { status = "skipped"; error = "Lead no longer exists"; return; }
        if (a.client_id && lead && lead.client_id !== a.client_id) { status = "skipped"; error = "Different client"; return; }
        const planBlock = await featureBlock(tx, a.client_id ?? lead?.client_id, "automations");
        if (planBlock) { status = "skipped"; error = planBlock; return; }
        if (lead && !matches(a.conditions, factsOf(lead, ev.callOutcome))) { status = "skipped"; error = "Conditions not met"; return; }

        for (const action of a.actions) {
          try {
            const r = await executeAction(tx, ev, lead, action, followUps, depth);
            steps.push({ action: action.type, ...r });
          } catch (e) {
            steps.push({ action: action.type, status: "failed", detail: e instanceof Error ? e.message.slice(0, 300) : "Error" });
          }
        }
        const failed = steps.filter((s) => s.status === "failed").length;
        status = failed === 0 ? "success" : failed === steps.length ? "failed" : "partial";
        if (lead) await rescoreLead(tx, lead.id);
      });
    } catch (e) {
      status = "failed"; error = e instanceof Error ? e.message.slice(0, 500) : "Unknown error";
    }
    await asSystem(async (tx) => {
      await tx`insert into agency.automation_runs (agency_id, automation_id, trigger, entity_id, status, steps, error, duration_ms)
               values (${ev.agencyId}, ${a.id}, ${ev.trigger}, ${ev.taskId ?? ev.leadId ?? null}, ${status}, ${tx.json(steps as never)}, ${error}, ${Date.now() - started})`;
      if ((status as string) !== "skipped") await tx`update agency.automations set run_count = run_count + 1, last_run_at = now() where id = ${a.id}`;
    });
    if ((status as string) !== "skipped") ran++;
  }
  for (const f of followUps) await runAutomations(f);
  return { ran };
}

async function executeAction(tx: Tx, ev: AutomationEvent, lead: LeadFacts | null, action: Action, followUps: AutomationEvent[], depth: number): Promise<Omit<Step, "action">> {
  const needLead = () => { if (!lead) throw new Error("This action needs a lead"); return lead; };
  switch (action.type) {
    case "assign_owner": {
      const l = needLead();
      let userId = action.userId ?? null;
      if (action.mode === "round_robin") {
        const staff = await tx<{ id: string; name: string; assigned_today: number }[]>`
          select p.id, p.full_name as name,
            (select count(*) from agency.leads x where x.owner_id = p.id and x.created_at > now() - interval '1 day')::int as assigned_today
            from agency.profiles p where p.agency_id = ${ev.agencyId} and p.role in ('owner','admin','member') and p.active`;
        userId = pickRoundRobin(staff.map((s) => ({ id: s.id, name: s.name, assignedToday: s.assigned_today })));
      }
      if (!userId) return { status: "failed", detail: "No team member available" };
      await tx`update agency.leads set owner_id = ${userId} where id = ${l.id}`;
      const [p] = await tx<{ full_name: string }[]>`select full_name from agency.profiles where id = ${userId}`;
      await addActivity(tx, { agencyId: ev.agencyId, clientId: l.client_id, leadId: l.id, type: "automation", body: `Assigned to ${p?.full_name || "team member"}`, actorType: "system" });
      await tx`insert into agency.notifications (agency_id, user_id, title, body, link)
               values (${ev.agencyId}, ${userId}, ${"New lead assigned: " + l.name}, ${l.interest ?? l.source}, ${"/leads/" + l.id})`;
      lead!.owner_id = userId;
      return { status: "ok", detail: `Owner: ${p?.full_name || userId}` };
    }
    case "create_task": {
      const l = lead;
      const due = new Date(Date.now() + action.dueInHours * 36e5);
      await insertTask(tx, { agencyId: ev.agencyId, clientId: l?.client_id ?? null, leadId: l?.id ?? null, title: l ? `${action.title} — ${l.name}` : action.title,
        dueAt: due, assigneeId: l?.owner_id ?? null, priority: action.priority, createdBy: null });
      return { status: "ok", detail: `Task due ${due.toISOString()}` };
    }
    case "set_stage": {
      const l = needLead();
      const [s] = await tx<{ id: string; label: string }[]>`select id, label from agency.pipeline_stages where client_id = ${l.client_id} and key = ${action.stageKey}`;
      if (!s) return { status: "failed", detail: `Stage "${action.stageKey}" does not exist for this client` };
      if (l.stage_key === action.stageKey) return { status: "skipped", detail: "Already in that stage" };
      await tx`update agency.leads set stage_id = ${s.id} where id = ${l.id}`;
      await addActivity(tx, { agencyId: ev.agencyId, clientId: l.client_id, leadId: l.id, type: "stage_change", body: `Moved to ${s.label} by automation`, actorType: "system" });
      followUps.push({ agencyId: ev.agencyId, trigger: "lead.stage_changed", leadId: l.id, depth: depth + 1 });
      return { status: "ok", detail: `Stage: ${s.label}` };
    }
    case "add_tag": {
      const l = needLead();
      await tx`update agency.leads set tags = (select array_agg(distinct t) from unnest(tags || ${[action.tag]}::text[]) t) where id = ${l.id}`;
      return { status: "ok", detail: `Tag: ${action.tag}` };
    }
    case "add_note": {
      const l = needLead();
      await addActivity(tx, { agencyId: ev.agencyId, clientId: l.client_id, leadId: l.id, type: "automation", body: action.text, actorType: "system" });
      return { status: "ok", detail: "Note added" };
    }
    case "set_follow_up": {
      const l = needLead();
      await tx`update agency.leads set next_follow_up_at = now() + ${action.inHours + " hours"}::interval where id = ${l.id}`;
      return { status: "ok", detail: `Follow-up in ${action.inHours}h` };
    }
    case "notify": {
      const targets = action.to === "owner_of_lead"
        ? (lead?.owner_id ? [lead.owner_id] : [])
        : (await tx<{ id: string }[]>`select id from agency.profiles where agency_id = ${ev.agencyId} and active and role = any(${action.to === "agency_owner" ? ["owner"] : ["owner", "admin", "member"]})`).map((r) => r.id);
      if (!targets.length) return { status: "skipped", detail: "Nobody to notify (lead has no owner?)" };
      for (const uid of targets)
        await tx`insert into agency.notifications (agency_id, user_id, title, body, link)
                 values (${ev.agencyId}, ${uid}, ${action.message.slice(0, 200)}, ${lead?.name ?? null}, ${lead ? "/leads/" + lead.id : null})`;
      return { status: "ok", detail: `${targets.length} notified` };
    }
    case "send_webhook": {
      const r = await sendWebhook(action.url, { event: ev.trigger, sent_at: new Date().toISOString(), lead: lead && {
        id: lead.id, name: lead.name, phone: lead.phone, email: lead.email, source: lead.source, city: lead.city, interest: lead.interest,
        budget: lead.budget, score: lead.score, stage: lead.stage_key, tags: lead.tags } });
      return r;
    }
    case "send_whatsapp": {
      const l = needLead();
      const r = await sendWhatsApp(l.id, { kind: "template", template: action.template, language: action.language }, { triggeredBy: "automation" });
      return { status: r.status, detail: r.detail };
    }
    case "send_email": {
      const l = needLead();
      const r = await sendEmail(l.id, action.subject, action.body, { triggeredBy: "automation" });
      return { status: r.status, detail: r.detail };
    }
    case "ai_qualify": {
      const l = needLead();
      const r = await qualifyLeadWithAi(tx, ev.agencyId, l.id);
      return r.ok ? { status: "ok", detail: "AI summary added to timeline" } : { status: r.configured ? "failed" : "skipped", detail: r.error };
    }
  }
}

/** Scheduler entry point: emits lead.stale and task.overdue for every agency. Idempotent per day via automation_runs. */
export async function runScheduledChecks(deadline = Date.now() + 60_000) {
  const autos = await asSystem((tx) => tx<{ id: string; agency_id: string; trigger: Trigger }[]>`
    select id, agency_id, trigger from agency.automations where enabled and trigger in ('lead.stale','task.overdue')`);
  const events = new Map<string, AutomationEvent>(); // one event per entity even if several automations listen
  for (const a of autos) {
    if (a.trigger === "lead.stale") {
      const leads = await asSystem((tx) => tx<{ id: string }[]>`
        select l.id from agency.leads l join agency.pipeline_stages s on s.id = l.stage_id
         where l.agency_id = ${a.agency_id} and s.kind = 'open' and coalesce(l.last_contacted_at, l.created_at) < now() - interval '3 days'
           and not exists (select 1 from agency.automation_runs r where r.automation_id = ${a.id} and r.entity_id = l.id and r.created_at > now() - interval '1 day')
         limit 200`);
      for (const l of leads) events.set(`stale:${l.id}`, { agencyId: a.agency_id, trigger: "lead.stale", leadId: l.id });
    } else {
      const tasks = await asSystem((tx) => tx<{ id: string; lead_id: string | null }[]>`
        select t.id, t.lead_id from agency.tasks t where t.agency_id = ${a.agency_id} and t.status = 'open' and t.due_at < now()
           and not exists (select 1 from agency.automation_runs r where r.automation_id = ${a.id} and r.entity_id = t.id)
         limit 200`);
      for (const t of tasks) events.set(`task:${t.id}`, { agencyId: a.agency_id, trigger: "task.overdue", taskId: t.id, leadId: t.lead_id ?? undefined });
    }
  }
  let processed = 0;
  for (const ev of events.values()) {
    if (Date.now() > deadline) break; // remaining events are picked up next run (dedup above prevents repeats)
    await runAutomations(ev); processed++;
  }
  return { events: events.size, processed };
}
