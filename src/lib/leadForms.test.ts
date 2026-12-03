import { describe, expect, it } from "vitest";
import { DEFAULT_FIELDS, parseFields, slugKey, validateSubmission, type FormField } from "./leadForms";

const FIELDS: FormField[] = [...DEFAULT_FIELDS, { key: "car_model", label: "Car model", type: "select", required: true, options: ["Creta", "Venue"] },
  { key: "budget", label: "Budget", type: "number", required: false }, { key: "exchange", label: "Have an exchange car?", type: "checkbox", required: false }];

describe("lead form builder rules", () => {
  it("accepts a valid field list and strips options from non-dropdowns", () => {
    const r = parseFields([...FIELDS, { key: "notes", label: "Notes", type: "textarea", required: false, options: ["x"] }]);
    expect(r.ok && r.fields.find((f) => f.key === "notes")?.options).toBeUndefined();
  });
  it("rejects duplicates, empty dropdowns, missing name or contact field, too many fields", () => {
    expect(parseFields([...DEFAULT_FIELDS, DEFAULT_FIELDS[0]]).ok).toBe(false);
    expect(parseFields([...DEFAULT_FIELDS, { key: "m", label: "M", type: "select", required: false, options: [] }]).ok).toBe(false);
    expect(parseFields([DEFAULT_FIELDS[1]]).ok).toBe(false);
    expect(parseFields([DEFAULT_FIELDS[0]]).ok).toBe(false);
    expect(parseFields(Array.from({ length: 21 }, (_, i) => ({ key: `f${i}`, label: `F${i}`, type: "text", required: false }))).ok).toBe(false);
    expect(parseFields([{ key: "../x", label: "Bad", type: "text", required: false }]).ok).toBe(false);
  });
  it("slugs labels into safe keys", () => {
    expect(slugKey("When do you plan to buy?")).toBe("when_do_you_plan_to_buy");
    expect(slugKey("!!!")).toBe("field");
  });
});

describe("lead form submissions", () => {
  it("validates and cleans values", () => {
    const r = validateSubmission(FIELDS, { name: " Asha ", phone: "+91 98765-43210", email: "", car_model: "Creta", budget: "12,00,000", exchange: "on" });
    expect(r).toEqual({ ok: true, values: { name: "Asha", phone: "+919876543210", car_model: "Creta", budget: "12,00,000", exchange: "Yes" } });
  });
  it("rejects missing required, bad email, bad phone, unknown dropdown option, non-number, over-long text", () => {
    expect(validateSubmission(FIELDS, { phone: "9876543210", car_model: "Creta" })).toMatchObject({ ok: false, field: "name" });
    expect(validateSubmission(FIELDS, { name: "A", phone: "9876543210", email: "nope", car_model: "Creta" })).toMatchObject({ ok: false, field: "email" });
    expect(validateSubmission(FIELDS, { name: "A", phone: "123", car_model: "Creta" })).toMatchObject({ ok: false, field: "phone" });
    expect(validateSubmission(FIELDS, { name: "A", phone: "9876543210", car_model: "Ferrari" })).toMatchObject({ ok: false, field: "car_model" });
    expect(validateSubmission(FIELDS, { name: "A", phone: "9876543210", car_model: "Creta", budget: "lots" })).toMatchObject({ ok: false, field: "budget" });
    expect(validateSubmission(FIELDS, { name: "x".repeat(301), phone: "9876543210", car_model: "Creta" })).toMatchObject({ ok: false, field: "name" });
  });
  it("ignores fields that are not on the form", () => {
    const r = validateSubmission(DEFAULT_FIELDS, { name: "A", phone: "9876543210", injected: "<script>" });
    expect(r.ok && "injected" in r.values).toBe(false);
  });
});
