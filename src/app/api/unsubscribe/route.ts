import crypto from "node:crypto";
import { asSystem } from "@/db/sql";
import { unsubscribeToken } from "@/services/messaging";

async function unsubscribe(req: Request) {
  const sp = new URL(req.url).searchParams;
  const l = sp.get("l") ?? "", t = sp.get("t") ?? "";
  const expected = /^[0-9a-f-]{36}$/.test(l) ? unsubscribeToken(l) : "";
  if (!expected || t.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(expected))) return new Response("Invalid link", { status: 400 });
  await asSystem((tx) => tx`update agency.leads set email_opted_out_at = coalesce(email_opted_out_at, now()) where id = ${l}`);
  return new Response("<!doctype html><meta name=viewport content='width=device-width'><body style='font-family:system-ui;padding:40px'><h1>You're unsubscribed</h1><p>You won't receive these emails again.</p>",
    { headers: { "content-type": "text/html; charset=utf-8" } });
}
export const GET = unsubscribe; // link click
export const POST = unsubscribe; // RFC 8058 one-click
