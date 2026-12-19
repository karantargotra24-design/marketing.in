import { describe, expect, it } from "vitest";
import { istInputValue, parseIstInput } from "./format";

describe("IST datetime-local handling (server time zone independent)", () => {
  it("reads a form value as IST", () => {
    expect(parseIstInput("2026-12-02T10:30")?.toISOString()).toBe("2026-12-02T05:00:00.000Z");
    expect(parseIstInput("2026-12-02T23:45:30")?.toISOString()).toBe("2026-12-02T18:15:30.000Z");
  });
  it("keeps explicit offsets, rejects garbage and empty", () => {
    expect(parseIstInput("2026-12-02T10:30:00Z")?.toISOString()).toBe("2026-12-02T10:30:00.000Z");
    expect(parseIstInput("not a date")).toBeNull();
    expect(parseIstInput("")).toBeNull();
    expect(parseIstInput(undefined)).toBeNull();
  });
  it("pre-fills in IST and round-trips", () => {
    expect(istInputValue("2026-12-02T05:00:00Z")).toBe("2026-12-02T10:30");
    expect(istInputValue(parseIstInput("2026-01-31T00:05"))).toBe("2026-01-31T00:05");
    expect(istInputValue(null)).toBe("");
  });
});
