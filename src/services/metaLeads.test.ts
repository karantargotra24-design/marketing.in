import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/db/sql", () => ({ asSystem: vi.fn() }));
vi.mock("./automationEngine", () => ({ runAutomations: vi.fn() }));
import { mapFieldData, parseLeadgenChanges } from "./metaLeads";
import { runProviderTest } from "@/integrations/providerTests";

describe("Meta Lead Ads payload parsing", () => {
  const payload = { object: "page", entry: [{ id: "102345678901234", time: 1, changes: [
    { field: "leadgen", value: { leadgen_id: "444555666777888", page_id: "102345678901234", form_id: "987654321", ad_id: "120200000000001", created_time: 1 } },
    { field: "feed", value: { item: "status" } },
  ] }] };
  it("extracts leadgen changes only", () => {
    expect(parseLeadgenChanges(payload)).toEqual([{ leadgenId: "444555666777888", pageId: "102345678901234", formId: "987654321", adId: "120200000000001" }]);
  });
  it("ignores other objects and malformed IDs", () => {
    expect(parseLeadgenChanges({ object: "instagram", entry: [] })).toEqual([]);
    expect(parseLeadgenChanges({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "../etc", page_id: "1" } }] }] })).toEqual([]);
    expect(parseLeadgenChanges(null)).toEqual([]);
  });
});

describe("Meta Lead Ads field mapping", () => {
  it("maps standard questions, custom fields by key/label, and keeps other answers", () => {
    const m = mapFieldData([
      { name: "full_name", values: ["Asha Sharma"] }, { name: "phone_number", values: ["+919876543210"] }, { name: "email", values: ["asha@example.com"] },
      { name: "city", values: ["Jammu"] }, { name: "car_model", values: ["Creta"] }, { name: "when_do_you_plan_to_buy?", values: ["This month"] },
    ], [{ key: "car_model", label: "Car model", type: "text" } as never]);
    expect(m).toMatchObject({ name: "Asha Sharma", phone: "+919876543210", email: "asha@example.com", city: "Jammu", custom: { car_model: "Creta" } });
    expect(m.answers).toEqual(["when do you plan to buy?: This month"]);
  });
  it("builds the name from first/last name", () => {
    expect(mapFieldData([{ name: "first_name", values: ["Ravi"] }, { name: "last_name", values: ["Gupta"] }]).name).toBe("Ravi Gupta");
  });
});

describe("Meta Lead Ads connection test", () => {
  const env = { META_ACCESS_TOKEN: "EAAleadsleadsleadsleadsleads", META_APP_SECRET: "appsecretappsecret", META_LEADS_VERIFY_TOKEN: "verify-token-verify" };
  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  it("leads_retrieval granted → Connected", async () => {
    const r = await runProviderTest("meta_leads", env, reply(200, { data: [{ permission: "leads_retrieval", status: "granted" }, { permission: "pages_manage_metadata", status: "granted" }] }));
    expect(r).toMatchObject({ ok: true, warnings: [] });
  });
  it("leads_retrieval missing or declined → permission", async () => {
    const r = await runProviderTest("meta_leads", env, reply(200, { data: [{ permission: "leads_retrieval", status: "declined" }] }));
    expect(r).toMatchObject({ ok: false, kind: "permission" });
  });
  it("expired token → auth", async () => {
    expect((await runProviderTest("meta_leads", env, reply(400, { error: { code: 190, error_subcode: 463 } }))).kind).toBe("auth");
  });
  it("missing webhook secret/verify token → credentials required, no API call", async () => {
    const f = reply(200, {});
    expect((await runProviderTest("meta_leads", { META_ACCESS_TOKEN: "x" }, f)).kind).toBe("not_configured");
    expect(f).not.toHaveBeenCalled();
  });
});
