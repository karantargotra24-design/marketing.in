import "server-only";
import crypto from "node:crypto";

/** Signed render time for public forms: rejects instant bot posts (< 2.5 s) and stale or forged pages (> 2 h). */
const key = () => process.env.SESSION_SECRET || "form-guard";
export function formStamp(token: string, now = Date.now()) {
  return `${now}.${crypto.createHmac("sha256", key()).update(`${token}.${now}`).digest("hex").slice(0, 32)}`;
}
export function checkFormStamp(token: string, stamp: string, now = Date.now()): "ok" | "too_fast" | "expired" | "invalid" {
  const [t, sig] = stamp.split(".");
  if (!/^\d{13}$/.test(t ?? "") || !/^[a-f0-9]{32}$/.test(sig ?? "")) return "invalid";
  const expected = crypto.createHmac("sha256", key()).update(`${token}.${t}`).digest("hex").slice(0, 32);
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return "invalid";
  const age = now - Number(t);
  if (age < 2500) return "too_fast";
  if (age > 2 * 3600e3) return "expired";
  return "ok";
}
