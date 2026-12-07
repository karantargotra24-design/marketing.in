import { describe, expect, it } from "vitest";
import { effectiveMode, explainGraphError, modeBlock, optKeyword, parseInbound, parseRecipients, TEST_MODE_AUTOMATION, TEST_MODE_RECIPIENT, toE164 } from "./whatsappRules";

describe("toE164", () => {
  it("normalises Indian mobiles written every common way", () => {
    for (const p of ["9876543210", "+91 98765 43210", "098765-43210", "0091 9876543210", "91-9876543210", "(+91) 98765.43210"]) expect(toE164(p)).toBe("919876543210");
  });
  it("keeps other countries with their code and rejects junk", () => {
    expect(toE164("+1 415 555 0100")).toBe("14155550100");
    expect(toE164("12345")).toBeNull();
    expect(toE164("1234567890")).toBeNull(); // 10 digits not starting 6-9: not an Indian mobile
    expect(toE164("1234567890123456")).toBeNull(); // longer than E.164
    expect(toE164(null)).toBeNull();
  });
});

describe("test / production mode", () => {
  const test = { mode: "test" as const, test_recipients: ["919876543210"] };
  const prod = { mode: "production" as const, test_recipients: [] };
  it("production needs the server lock open as well as the setting", () => {
    expect(effectiveMode(prod, {})).toBe("test");
    expect(effectiveMode(prod, { WHATSAPP_ALLOW_PRODUCTION: "1" })).toBe("production");
    expect(effectiveMode(test, { WHATSAPP_ALLOW_PRODUCTION: "1" })).toBe("test");
  });
  it("test mode: automations never send, people only to allow-listed numbers", () => {
    expect(modeBlock(test, "919876543210", "automation", {})).toBe(TEST_MODE_AUTOMATION);
    expect(modeBlock(test, "919876543210", "user", {})).toBeNull();
    expect(modeBlock(test, "919999999999", "user", {})).toBe(TEST_MODE_RECIPIENT);
    expect(modeBlock(test, null, "user", {})).toBe(TEST_MODE_RECIPIENT);
  });
  it("production mode with the lock open allows normal sending (consent rules still apply elsewhere)", () => {
    expect(modeBlock(prod, "919999999999", "automation", { WHATSAPP_ALLOW_PRODUCTION: "1" })).toBeNull();
    expect(modeBlock(prod, "919999999999", "automation", {})).toBe(TEST_MODE_AUTOMATION);
  });
});

describe("parseRecipients", () => {
  it("normalises, de-duplicates and caps at Meta's 5", () => {
    expect(parseRecipients("+91 98765 43210\n9876543210, 9812345678")).toEqual({ ok: true, numbers: ["919876543210", "919812345678"] });
    expect(parseRecipients("")).toEqual({ ok: true, numbers: [] });
    expect(parseRecipients("9876543210\n123").ok).toBe(false);
    expect(parseRecipients(["9800000001", "9800000002", "9800000003", "9800000004", "9800000005", "9800000006"].join("\n")).ok).toBe(false);
  });
});

describe("Graph errors", () => {
  it("explains the codes people hit with the test number", () => {
    expect(explainGraphError(131030)).toMatch(/allowed list/);
    expect(explainGraphError(190)).toMatch(/expired/);
    expect(explainGraphError(131047)).toMatch(/24 hours/);
    expect(explainGraphError(999999)).toBeNull();
    expect(explainGraphError(undefined)).toBeNull();
  });
});

describe("parseInbound", () => {
  it("text, buttons and interactive replies become text", () => {
    expect(parseInbound({ type: "text", text: { body: "Price?" } })).toMatchObject({ text: "Price?", kind: "text" });
    expect(parseInbound({ type: "button", button: { text: "Yes" } }).text).toBe("Yes");
    expect(parseInbound({ type: "interactive", interactive: { list_reply: { title: "Test drive" } } }).text).toBe("Test drive");
  });
  it("media keeps Meta's id and caption, location and unknown types are labelled", () => {
    expect(parseInbound({ type: "image", image: { id: "MEDIA1", caption: "RC copy" } })).toEqual({ text: "[image] RC copy", kind: "media", mediaType: "image", mediaId: "MEDIA1" });
    expect(parseInbound({ type: "document", document: { id: "D1", filename: "quote.pdf" } }).text).toBe("[document] quote.pdf");
    expect(parseInbound({ type: "location", location: { latitude: 32.7, longitude: 74.8, name: "Gandhi Nagar" } }).text).toBe("[location] Gandhi Nagar 32.7,74.8");
    expect(parseInbound({ type: "unsupported" })).toMatchObject({ text: "[unsupported]", kind: "other" });
  });
});

describe("opt keywords", () => {
  it("recognises STOP/START in English and Hinglish, not normal sentences", () => {
    expect(optKeyword(" stop ")).toBe("out");
    expect(optKeyword("Band karo!")).toBe("out");
    expect(optKeyword("START")).toBe("in");
    expect(optKeyword("please don't stop the offer")).toBeNull();
  });
});
