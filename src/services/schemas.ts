import { z } from "zod";
import { parseIstInput } from "@/lib/format";

const opt = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional().transform((v) => v ?? null);
const money = z.union([z.literal(""), z.coerce.number().min(0).max(1e11)]).optional().transform((v) => (v === "" || v == null ? null : v));
export const SOURCES = ["meta_ads","google_ads","website","whatsapp","walk_in","referral","marketplace","phone_call","instagram","other"] as const;

export const clientSchema = z.object({
  name: z.string().trim().min(1, "Client name is required").max(120),
  industry: opt(80), city: opt(80), website: opt(300).refine((v) => !v || /^https?:\/\//.test(v), "Website must start with http(s)://"),
  phone: opt(30), monthly_budget: money,
  pipeline_template: z.enum(["general", "automotive", "real_estate", "services", "auto"]).default("auto"),
});
export const clientUpdateSchema = clientSchema.omit({ pipeline_template: true }).extend({
  status: z.enum(["active", "paused", "archived"]), notes: opt(4000),
});

export const leadSchema = z.object({
  clientId: z.string().uuid("Choose a client"),
  name: z.string().trim().min(1, "Name is required").max(120),
  phone: opt(30).refine((v) => !v || v.replace(/\D/g, "").length >= 10, "Phone needs at least 10 digits"),
  email: opt(254).refine((v) => !v || z.string().email().safeParse(v).success, "Invalid email"),
  city: opt(80), source: z.enum(SOURCES).default("other"), interest: opt(200), budget: money, value: money,
  ownerId: z.string().uuid().or(z.literal("")).optional().transform((v) => v || null),
  stageKey: z.string().regex(/^[a-z0-9_]{1,40}$/).or(z.literal("")).optional().transform((v) => v || null),
  tags: z.string().max(300).optional().transform((v) => (v ?? "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 15)),
});

export const taskSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  dueAt: z.string().optional().refine((v) => !v || parseIstInput(v) !== null, "Invalid date").transform((v) => parseIstInput(v)),
  assigneeId: z.string().uuid().or(z.literal("")).optional().transform((v) => v || null),
  priority: z.enum(["low", "normal", "high"]).default("normal"),
  leadId: z.string().uuid().or(z.literal("")).optional().transform((v) => v || null),
  clientId: z.string().uuid().or(z.literal("")).optional().transform((v) => v || null),
});

export const callSchema = z.object({
  direction: z.enum(["inbound", "outbound"]), status: z.enum(["completed", "no_answer", "busy", "failed", "voicemail"]),
  outcome: z.enum(["interested", "not_interested", "callback", "booked", "wrong_number", "other"]).or(z.literal("")).optional().transform((v) => v || null),
  durationMin: z.coerce.number().min(0).max(600).optional().default(0), summary: opt(4000),
});

export const fd2obj = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
