import { z } from "zod";

export const TRIGGERS = {
  "lead.created": "A new lead is added (form, webhook, import or manual)",
  "lead.stage_changed": "A lead moves to another pipeline stage",
  "call.logged": "A call is logged on a lead",
  "lead.stale": "A lead has had no contact for N days (checked by the scheduler)",
  "task.overdue": "A task passes its due time (checked by the scheduler)",
  "whatsapp.received": "A contact sends a WhatsApp message",
} as const;
export type Trigger = keyof typeof TRIGGERS;

export const FIELDS = {
  source: "Lead source", stage: "Stage key", score: "Lead score", city: "City", budget: "Budget (₹)",
  interest: "Interest", tags: "Tags", has_owner: "Has owner (true/false)", call_outcome: "Call outcome", idle_days: "Days since contact",
} as const;
export const OPS = { eq: "is", neq: "is not", gt: "greater than", gte: "at least", lt: "less than", contains: "contains", in: "is one of" } as const;

export const conditionSchema = z.object({
  field: z.enum(Object.keys(FIELDS) as [keyof typeof FIELDS, ...(keyof typeof FIELDS)[]]),
  op: z.enum(Object.keys(OPS) as [keyof typeof OPS, ...(keyof typeof OPS)[]]),
  value: z.string().trim().max(200),
});
export type Condition = z.infer<typeof conditionSchema>;

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("assign_owner"), mode: z.enum(["round_robin", "user"]), userId: z.string().uuid().optional() }),
  z.object({ type: z.literal("create_task"), title: z.string().trim().min(1).max(200), dueInHours: z.coerce.number().int().min(0).max(24 * 60), priority: z.enum(["low", "normal", "high"]).default("normal") }),
  z.object({ type: z.literal("set_stage"), stageKey: z.string().trim().regex(/^[a-z0-9_]{1,40}$/) }),
  z.object({ type: z.literal("add_tag"), tag: z.string().trim().min(1).max(40) }),
  z.object({ type: z.literal("add_note"), text: z.string().trim().min(1).max(1000) }),
  z.object({ type: z.literal("notify"), to: z.enum(["owner_of_lead", "agency_owner", "all_staff"]), message: z.string().trim().min(1).max(300) }),
  z.object({ type: z.literal("set_follow_up"), inHours: z.coerce.number().int().min(1).max(24 * 60) }),
  z.object({ type: z.literal("send_webhook"), url: z.string().trim().url().max(500).refine((u) => u.startsWith("https://"), "Webhook URL must use https") }),
  z.object({ type: z.literal("send_whatsapp"), template: z.string().trim().min(1).max(120), language: z.string().trim().max(10).default("en") }),
  z.object({ type: z.literal("send_email"), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(4000) }),
  z.object({ type: z.literal("ai_qualify") }),
]);
export type Action = z.infer<typeof actionSchema>;

export const ACTION_LABELS: Record<Action["type"], string> = {
  assign_owner: "Assign owner", create_task: "Create follow-up task", set_stage: "Move to stage", add_tag: "Add tag",
  add_note: "Add note", notify: "Send in-app notification", set_follow_up: "Set next follow-up", send_webhook: "Send webhook (HTTPS POST)",
  send_whatsapp: "Send WhatsApp template", send_email: "Send email", ai_qualify: "AI lead qualification",
};

export const automationSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  description: z.string().trim().max(400).optional().default(""),
  clientId: z.string().uuid().nullable(),
  trigger: z.enum(Object.keys(TRIGGERS) as [Trigger, ...Trigger[]]),
  conditions: z.array(conditionSchema).max(10),
  actions: z.array(actionSchema).min(1, "Add at least one action").max(10),
  enabled: z.boolean(),
});

export type Facts = Record<keyof typeof FIELDS, string | number | boolean | string[] | null>;

/** All conditions must hold (AND). Comparisons are case-insensitive for text. */
export function matches(conditions: Condition[], facts: Partial<Facts>): boolean {
  return conditions.every((c) => {
    const actual = facts[c.field];
    const want = c.value.trim().toLowerCase();
    if (Array.isArray(actual)) {
      const list = actual.map((x) => String(x).toLowerCase());
      if (c.op === "contains" || c.op === "eq") return list.includes(want);
      if (c.op === "neq") return !list.includes(want);
      if (c.op === "in") return want.split(",").map((s) => s.trim()).some((w) => list.includes(w));
      return false;
    }
    if (actual == null) return c.op === "neq" || (c.op === "eq" && (want === "" || want === "null"));
    const a = String(actual).toLowerCase();
    const an = Number(actual), wn = Number(want);
    switch (c.op) {
      case "eq": return a === want;
      case "neq": return a !== want;
      case "contains": return a.includes(want);
      case "in": return want.split(",").map((s) => s.trim()).includes(a);
      case "gt": return Number.isFinite(an) && Number.isFinite(wn) && an > wn;
      case "gte": return Number.isFinite(an) && Number.isFinite(wn) && an >= wn;
      case "lt": return Number.isFinite(an) && Number.isFinite(wn) && an < wn;
    }
  });
}

/** Picks the next owner in rotation: the staff member with the fewest leads assigned today, then by name. */
export function pickRoundRobin(staff: { id: string; assignedToday: number; name: string }[]): string | null {
  if (!staff.length) return null;
  return [...staff].sort((a, b) => a.assignedToday - b.assignedToday || a.name.localeCompare(b.name))[0].id;
}
