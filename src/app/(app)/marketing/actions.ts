"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { upsertCampaign, upsertMetric } from "@/db/marketing";
import { requireStaff } from "@/services/auth";
import { mapHeaders, METRIC_ALIASES, parseCsv, parseDay, toNumber } from "@/services/csv";
import { fail, ok, type ActionState } from "@/lib/actionState";

const campaignSchema = z.object({
  clientId: z.string().uuid("Choose a client"), platform: z.enum(["meta", "google", "other"]), name: z.string().trim().min(1, "Name is required").max(200),
  objective: z.enum(["leads", "sales", "traffic", "awareness", "engagement", "messages", "calls"]),
  daily_budget: z.union([z.literal(""), z.coerce.number().min(0)]).transform((v) => (v === "" ? null : v)),
});
export async function createCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = campaignSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  try {
    await asUser(u.userId, async (tx) => {
      const [r] = await tx<{ id: string }[]>`insert into agency.campaigns (agency_id, client_id, platform, name, objective, daily_budget)
        values (${u.agencyId}, ${p.data.clientId}, ${p.data.platform}, ${p.data.name}, ${p.data.objective}, ${p.data.daily_budget}) returning id`;
      await audit(tx, u, "campaign.create", "campaign", r.id);
    });
  } catch (e) { return fail(String(e).includes("unique") ? "A campaign with this name already exists for this client and platform" : "Could not create campaign"); }
  revalidatePath("/marketing");
  return ok("Campaign added");
}

const metricSchema = z.object({
  campaignId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  spend: z.coerce.number().min(0), impressions: z.coerce.number().int().min(0), clicks: z.coerce.number().int().min(0),
  leads: z.coerce.number().int().min(0), conversions: z.coerce.number().int().min(0).default(0), revenue: z.coerce.number().min(0).default(0),
});
export async function addMetricAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const p = metricSchema.safeParse(Object.fromEntries(fd.entries()));
  if (!p.success) return fail(p.error.issues[0].message);
  await asUser(u.userId, async (tx) => {
    const [c] = await tx<{ client_id: string }[]>`select client_id from agency.campaigns where id = ${p.data.campaignId}`;
    if (!c) throw new Error("Campaign not found");
    await upsertMetric(tx, u.agencyId, c.client_id, p.data.campaignId, p.data);
  });
  revalidatePath("/marketing");
  return ok("Saved (existing numbers for that day are replaced)");
}

export async function setCampaignStatusAction(fd: FormData) {
  const u = await requireStaff();
  const id = z.string().uuid().parse(fd.get("id"));
  const status = z.enum(["draft", "active", "paused", "ended"]).parse(fd.get("status"));
  await asUser(u.userId, async (tx) => { await tx`update agency.campaigns set status = ${status} where id = ${id}`; await audit(tx, u, "campaign.status", "campaign", id, { status }); });
  revalidatePath("/marketing");
}

/** Imports an Ads Manager / Google Ads CSV. Rows upsert by (campaign, day), so re-importing the same export is safe. */
export async function importMetricsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireStaff();
  const clientId = z.string().uuid().safeParse(fd.get("clientId"));
  const platform = z.enum(["meta", "google", "other"]).safeParse(fd.get("platform"));
  if (!clientId.success || !platform.success) return fail("Choose client and platform");
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return fail("Choose a CSV file");
  if (file.size > 3_000_000) return fail("File too large (max 3 MB)");
  const rows = parseCsv(await file.text());
  const headerIdx = rows.findIndex((r) => mapHeaders(r, METRIC_ALIASES).campaign != null); // Google exports have title rows first
  if (headerIdx < 0) return fail("Could not find a 'Campaign name' column");
  const map = mapHeaders(rows[headerIdx], METRIC_ALIASES);
  const fallbackDate = parseDay(String(fd.get("date") ?? ""));
  if (map.date == null && !fallbackDate) return fail("This file has no Day/Date column: pick the date these numbers are for");
  let n = 0; const skipped: string[] = [];
  await asUser(u.userId, async (tx) => {
    for (const [i, r] of rows.slice(headerIdx + 1, headerIdx + 5001).entries()) {
      const get = (k: string) => (map[k] != null ? r[map[k]] : undefined);
      const name = get("campaign")?.trim();
      if (!name || /^total/i.test(name)) continue;
      const date = map.date != null ? parseDay(get("date")) : fallbackDate;
      if (!date) { skipped.push(`row ${headerIdx + i + 2}`); continue; }
      const cid = await upsertCampaign(tx, u.agencyId, clientId.data, platform.data, name.slice(0, 200));
      await upsertMetric(tx, u.agencyId, clientId.data, cid, { date, spend: toNumber(get("spend")), impressions: Math.round(toNumber(get("impressions"))),
        clicks: Math.round(toNumber(get("clicks"))), leads: Math.round(toNumber(get("leads"))), conversions: Math.round(toNumber(get("conversions"))), revenue: toNumber(get("revenue")) });
      n++;
    }
    await audit(tx, u, "metrics.import", "client", clientId.data, { rows: n, platform: platform.data });
  });
  revalidatePath("/marketing"); revalidatePath("/dashboard");
  return n ? ok(`Imported ${n} row${n === 1 ? "" : "s"}.${skipped.length ? ` Skipped ${skipped.length} without a valid date.` : ""}`) : fail("No campaign rows found");
}
