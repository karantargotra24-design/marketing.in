"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { asUser } from "@/db/sql";
import { audit } from "@/db/audit";
import { requireOwner } from "@/services/auth";
import { sendTestMessage, syncTemplates } from "@/services/whatsapp";
import { parseRecipients, PRODUCTION_PHRASE, productionUnlocked, toE164 } from "@/lib/whatsappRules";
import { rateLimit } from "@/lib/rateLimit";
import { fail, ok, type ActionState } from "@/lib/actionState";

const PATH = "/integrations/whatsapp";

/** Test recipients (your own numbers, also added in Meta's allowed list) and the WhatsApp Business Account ID. */
export async function saveWaSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const rec = parseRecipients(String(fd.get("recipients") ?? ""));
  if (!rec.ok) return fail(rec.error);
  const waba = String(fd.get("waba_id") ?? "").trim();
  if (waba && !/^\d{5,30}$/.test(waba)) return fail("WhatsApp Business Account ID is digits only");
  await asUser(u.userId, async (tx) => {
    await tx`insert into agency.whatsapp_settings (agency_id, test_recipients, waba_id, updated_by) values (${u.agencyId}, ${rec.numbers}, ${waba || null}, ${u.userId})
             on conflict (agency_id) do update set test_recipients = excluded.test_recipients, waba_id = excluded.waba_id, updated_by = excluded.updated_by`;
    await audit(tx, u, "whatsapp.settings", "whatsapp", null, { recipients: rec.numbers.length, waba: Boolean(waba) });
  });
  revalidatePath(PATH);
  return ok(`Saved ${rec.numbers.length} test recipient${rec.numbers.length === 1 ? "" : "s"}`);
}

/**
 * Test ↔ production. Back to test is always allowed. Production needs: WHATSAPP_ALLOW_PRODUCTION=1 on the server (set only
 * after the business owner's approval), a passing connection test, and the confirmation phrase typed by the Super Admin.
 */
export async function setWaModeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  const mode = z.enum(["test", "production"]).parse(fd.get("mode"));
  if (mode === "production") {
    if (!productionUnlocked()) return fail("Production is locked on the server. It opens only when WHATSAPP_ALLOW_PRODUCTION=1 is set after written approval.");
    if (String(fd.get("confirm") ?? "").trim() !== PRODUCTION_PHRASE) return fail(`Type ${PRODUCTION_PHRASE} to confirm`);
  }
  const r = await asUser(u.userId, async (tx) => {
    if (mode === "production") {
      const [t] = await tx<{ last_test_ok: boolean | null }[]>`select last_test_ok from agency.integrations where agency_id = ${u.agencyId} and provider = 'whatsapp'`;
      if (!t?.last_test_ok) return "Run a passing connection test first";
    }
    await tx`insert into agency.whatsapp_settings (agency_id, mode, updated_by, production_approved_by, production_approved_at)
             values (${u.agencyId}, ${mode}, ${u.userId}, ${mode === "production" ? u.userId : null}, ${mode === "production" ? new Date() : null})
             on conflict (agency_id) do update set mode = excluded.mode, updated_by = excluded.updated_by,
               production_approved_by = excluded.production_approved_by, production_approved_at = excluded.production_approved_at`;
    await audit(tx, u, mode === "production" ? "whatsapp.production_enabled" : "whatsapp.test_mode", "whatsapp", null, {});
    return null;
  });
  if (r) return fail(r);
  revalidatePath(PATH);
  return ok(mode === "production" ? "Production mode on: automations and replies to any opted-in contact can now send" : "Test mode on: only test recipients can receive messages, automations send nothing");
}

/** One real message to one of your own allow-listed numbers. */
export async function sendWaTestAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await requireOwner();
  if (!rateLimit(`watest:${u.userId}`, 5, 10 * 60_000).ok) return fail("At most 5 test messages per 10 minutes");
  const to = toE164(String(fd.get("to") ?? ""));
  if (!to) return fail("Pick a test recipient");
  const kind = fd.get("kind") === "text" ? "text" : "template";
  const msg = kind === "text"
    ? { kind: "text" as const, text: String(fd.get("text") ?? "").trim().slice(0, 1000) || "Test message from ScapeMedia OS" }
    : { kind: "template" as const, template: "hello_world", language: "en_US" };
  const r = await sendTestMessage(u.agencyId, u.userId, to, msg);
  await asUser(u.userId, (tx) => audit(tx, u, "whatsapp.test_message", "whatsapp", null, { kind, status: r.status }));
  revalidatePath(PATH);
  return r.status === "ok" ? ok(r.detail) : fail(r.detail);
}

export async function syncWaTemplatesAction(): Promise<ActionState> {
  const u = await requireOwner();
  if (!rateLimit(`watpl:${u.userId}`, 6, 60 * 60_000).ok) return fail("Template sync is limited to 6 per hour");
  const r = await syncTemplates(u.agencyId);
  await asUser(u.userId, (tx) => audit(tx, u, "whatsapp.templates_sync", "whatsapp", null, { ok: r.ok }));
  revalidatePath(PATH);
  return r.ok ? ok(`${r.count} template${r.count === 1 ? "" : "s"} synced from WhatsApp Manager`) : fail(r.error);
}
