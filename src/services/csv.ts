/** RFC 4180 CSV parsing/serialising (quotes, commas and newlines inside fields). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

/** Neutralises spreadsheet formulas (CSV injection) and quotes when needed. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join("; ") : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Maps header names (including Meta/Google exports) to our field names. */
export function mapHeaders(headers: string[], aliases: Record<string, string[]>): Record<string, number> {
  const out: Record<string, number> = {};
  const n = headers.map(norm);
  for (const [field, names] of Object.entries(aliases)) {
    const idx = n.findIndex((h) => names.map(norm).includes(h));
    if (idx >= 0) out[field] = idx;
  }
  return out;
}

export const LEAD_ALIASES: Record<string, string[]> = {
  name: ["name", "full name", "full_name", "customer name", "lead name"],
  phone: ["phone", "phone number", "phone_number", "mobile", "mobile number", "contact"],
  email: ["email", "email address", "e mail"],
  city: ["city", "location"],
  source: ["source", "lead source", "platform"],
  interest: ["interest", "product", "model", "car model", "requirement", "service"],
  budget: ["budget", "budget inr"],
  stage: ["stage", "status"],
};

export const METRIC_ALIASES: Record<string, string[]> = {
  campaign: ["campaign", "campaign name"],
  date: ["date", "day", "reporting starts", "reporting start", "day date"],
  spend: ["spend", "amount spent", "amount spent inr", "cost", "spend inr"],
  impressions: ["impressions", "impr", "impr."],
  clicks: ["clicks", "link clicks", "clicks all"],
  leads: ["leads", "results", "on facebook leads", "meta leads"],
  conversions: ["conversions", "conv", "conv."],
  revenue: ["revenue", "conv value", "conversion value", "purchase conversion value", "purchases conversion value"],
};

export const toNumber = (v: string | undefined) => {
  if (v == null) return 0;
  const n = Number(v.replace(/[₹,\s]/g, "").replace(/^--$/, "0"));
  return Number.isFinite(n) ? n : 0;
};

/** Accepts yyyy-mm-dd, dd/mm/yyyy, dd-mm-yyyy. Returns yyyy-mm-dd or null. */
export function parseDay(v: string | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

const SOURCES = ["meta_ads","google_ads","website","whatsapp","walk_in","referral","marketplace","phone_call","instagram","other"];
export function normaliseSource(v: string | undefined): string {
  const s = (v ?? "").toLowerCase().replace(/[\s-]+/g, "_");
  if (SOURCES.includes(s)) return s;
  if (/facebook|meta|fb/.test(s)) return "meta_ads";
  if (/google|adwords/.test(s)) return "google_ads";
  if (/insta/.test(s)) return "instagram";
  if (/whats/.test(s)) return "whatsapp";
  if (/walk/.test(s)) return "walk_in";
  if (/refer/.test(s)) return "referral";
  if (/web|site|form/.test(s)) return "website";
  if (/cardekho|carwale|olx|99acres|magicbricks|housing|justdial|indiamart|market/.test(s)) return "marketplace";
  if (/call|phone/.test(s)) return "phone_call";
  return "other";
}
