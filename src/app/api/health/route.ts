import { db } from "@/db/sql";
import { readServerEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
export async function GET() {
  const env = readServerEnv();
  if (!env.ok) return Response.json({ ok: false, error: "not configured" }, { status: 503 });
  try { await db()`select 1`; return Response.json({ ok: true, db: "up" }); }
  catch { return Response.json({ ok: false, db: "down" }, { status: 503 }); }
}
