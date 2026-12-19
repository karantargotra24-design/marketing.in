import type { Action, Condition, Trigger } from "./automationRules";

export const TEMPLATES: { key: string; name: string; description: string; trigger: Trigger; conditions: Condition[]; actions: Action[] }[] = [
  { key: "speed_to_lead", name: "Speed-to-lead: assign and call in 15 min", description: "Every new lead gets an owner by rotation, a 15-minute call task and a notification.",
    trigger: "lead.created", conditions: [], actions: [
      { type: "assign_owner", mode: "round_robin" }, { type: "create_task", title: "Call new lead", dueInHours: 0, priority: "high" },
      { type: "set_follow_up", inHours: 1 }, { type: "notify", to: "owner_of_lead", message: "New lead assigned: call within 15 minutes" } ] },
  { key: "hot_lead_alert", name: "Hot lead alert", description: "Notify the agency owner when a high-intent lead arrives from ads.",
    trigger: "lead.created", conditions: [{ field: "score", op: "gte", value: "60" }, { field: "source", op: "in", value: "meta_ads, google_ads, website" }],
    actions: [{ type: "add_tag", tag: "priority" }, { type: "notify", to: "agency_owner", message: "High-intent lead from ads" }] },
  { key: "test_drive_confirm", name: "Test drive booked → confirmation", description: "When a dealership lead reaches Test drive, send the WhatsApp template and set a reminder.",
    trigger: "lead.stage_changed", conditions: [{ field: "stage", op: "eq", value: "test_drive" }],
    actions: [{ type: "send_whatsapp", template: "test_drive_confirmation", language: "en" }, { type: "create_task", title: "Confirm test drive slot", dueInHours: 24, priority: "normal" }] },
  { key: "callback", name: "Callback requested", description: "Schedule a follow-up when a call ends in 'call back later'.",
    trigger: "call.logged", conditions: [{ field: "call_outcome", op: "eq", value: "callback" }],
    actions: [{ type: "set_follow_up", inHours: 24 }, { type: "create_task", title: "Call back", dueInHours: 24, priority: "normal" }] },
  { key: "stale_rescue", name: "Stale lead rescue", description: "Daily: leads with no contact for 3+ days get a task and an AI next-step suggestion.",
    trigger: "lead.stale", conditions: [{ field: "score", op: "gte", value: "30" }],
    actions: [{ type: "create_task", title: "Re-engage stale lead", dueInHours: 4, priority: "normal" }, { type: "ai_qualify" }] },
  { key: "wa_enquiry_followup", name: "WhatsApp enquiry → owner + follow-up", description: "When a contact without an owner messages on WhatsApp: assign an owner by rotation, tag it and set a follow-up. Sends nothing.",
    trigger: "whatsapp.received", conditions: [{ field: "has_owner", op: "eq", value: "false" }], actions: [
      { type: "assign_owner", mode: "round_robin" }, { type: "add_tag", tag: "whatsapp" }, { type: "set_follow_up", inHours: 1 } ] },
  { key: "wa_onboarding_welcome", name: "WhatsApp onboarding welcome (template)", description: "New client lead with opt-in gets your approved welcome template and a check-in task. Sends only in production mode with an approved template.",
    trigger: "lead.created", conditions: [{ field: "source", op: "neq", value: "whatsapp" }], actions: [
      { type: "send_whatsapp", template: "welcome_onboarding", language: "en" }, { type: "create_task", title: "Onboarding check-in call", dueInHours: 24, priority: "normal" } ] },
  { key: "sheet_sync", name: "Send new leads to Google Sheets / Zapier", description: "POST each new lead to an HTTPS webhook (Apps Script, Zapier, Make).",
    trigger: "lead.created", conditions: [], actions: [{ type: "send_webhook", url: "https://example.com/replace-with-your-webhook" }] },
];
