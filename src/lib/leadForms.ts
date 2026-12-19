import { z } from "zod";

/** Hosted lead forms: field definitions and submission validation (shared by the builder, server actions and the public page). */
export const FIELD_TYPES = { text: "Short text", textarea: "Long text", email: "Email", tel: "Phone", number: "Number", select: "Dropdown", checkbox: "Checkbox" } as const;
export type FieldType = keyof typeof FIELD_TYPES;
export type FormField = { key: string; label: string; type: FieldType; required: boolean; options?: string[] };

/** Keys that fill the lead's own columns; anything else is matched to the client's custom fields or kept as a form answer. */
export const STANDARD_KEYS = ["name", "phone", "email", "city", "interest", "budget"] as const;
export const DEFAULT_FIELDS: FormField[] = [
  { key: "name", label: "Full name", type: "text", required: true },
  { key: "phone", label: "Mobile number", type: "tel", required: true },
  { key: "email", label: "Email", type: "email", required: false },
];

export const slugKey = (label: string) => label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "field";

const fieldSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,40}$/),
  label: z.string().trim().min(1).max(80),
  type: z.enum(Object.keys(FIELD_TYPES) as [FieldType, ...FieldType[]]),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
});

/** Validates a builder's field list: 1–20 fields, unique keys, dropdowns need options, a name and a phone or email field. */
export function parseFields(raw: unknown): { ok: true; fields: FormField[] } | { ok: false; error: string } {
  const p = z.array(fieldSchema).min(1, "Add at least one field").max(20, "At most 20 fields").safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const keys = new Set<string>();
  for (const f of p.data) {
    if (keys.has(f.key)) return { ok: false, error: `Two fields share the name “${f.label}”` };
    keys.add(f.key);
    if (f.type === "select" && !f.options?.length) return { ok: false, error: `Dropdown “${f.label}” needs options` };
  }
  if (!keys.has("name")) return { ok: false, error: "Keep the name field (key: name)" };
  if (!keys.has("phone") && !keys.has("email")) return { ok: false, error: "Keep a phone or an email field so the lead can be contacted" };
  return { ok: true, fields: p.data.map((f) => (f.type === "select" ? f : { ...f, options: undefined })) };
}

/** Validates one public submission against the form's fields. Returns clean string values keyed by field key. */
export function validateSubmission(fields: FormField[], input: Record<string, unknown>): { ok: true; values: Record<string, string> } | { ok: false; error: string; field: string } {
  const values: Record<string, string> = {};
  for (const f of fields) {
    const raw = input[f.key];
    let v = f.type === "checkbox" ? (raw === "on" || raw === "true" || raw === true ? "Yes" : "") : String(raw ?? "").trim();
    if (v.length > (f.type === "textarea" ? 2000 : 300)) return { ok: false, error: `${f.label} is too long`, field: f.key };
    if (!v) { if (f.required) return { ok: false, error: `Please fill in ${f.label}`, field: f.key }; continue; }
    if (f.type === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return { ok: false, error: `Enter a valid email for ${f.label}`, field: f.key };
    if (f.type === "tel") { const digits = v.replace(/\D/g, ""); if (digits.length < 10 || digits.length > 13) return { ok: false, error: `Enter a valid phone number for ${f.label}`, field: f.key }; v = v.replace(/[^\d+]/g, ""); }
    if (f.type === "number" && !/^-?\d+(\.\d+)?$/.test(v.replace(/,/g, ""))) return { ok: false, error: `${f.label} must be a number`, field: f.key };
    if (f.type === "select" && !f.options?.includes(v)) return { ok: false, error: `Choose an option for ${f.label}`, field: f.key };
    values[f.key] = v;
  }
  return { ok: true, values };
}
