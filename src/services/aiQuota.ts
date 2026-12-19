import "server-only";
import { asSystem } from "@/db/sql";

/**
 * Daily AI call cap per agency, so one busy automation or user can't burn the free provider's quota (or, if Claude is
 * switched on, real money). Counts successful AI replies since midnight IST across chat, lead qualification and
 * WhatsApp reply suggestions. AI_DAILY_LIMIT overrides the default; 0 pauses AI entirely.
 */
export const DEFAULT_AI_DAILY_LIMIT = 200;

export function aiDailyLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.AI_DAILY_LIMIT?.trim();
  if (!raw) return DEFAULT_AI_DAILY_LIMIT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_AI_DAILY_LIMIT;
}

export function quotaMessage(used: number, limit: number): string | null {
  if (limit === 0) return "AI is paused: the daily AI limit is set to 0 (AI_DAILY_LIMIT).";
  return used >= limit ? `Daily AI limit reached (${limit} AI replies today). It resets at midnight IST; an owner can raise AI_DAILY_LIMIT.` : null;
}

/** Returns why AI is blocked right now, or null when the call may go ahead. Agency-wide count, so it runs as system. */
export async function aiQuotaBlock(agencyId: string): Promise<string | null> {
  const limit = aiDailyLimit();
  if (limit === 0) return quotaMessage(0, 0);
  const used = await asSystem(async (tx) => {
    const [r] = await tx<{ n: number }[]>`
      with since as (select (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as t)
      select ((select count(*) from agency.ai_messages, since where agency_id = ${agencyId} and role = 'assistant' and created_at >= since.t)
            + (select count(*) from agency.ai_reply_suggestions, since where agency_id = ${agencyId} and created_at >= since.t)
            + (select count(*) from agency.activities, since where agency_id = ${agencyId} and type = 'ai' and created_at >= since.t))::int as n`;
    return r?.n ?? 0;
  });
  return quotaMessage(used, limit);
}
