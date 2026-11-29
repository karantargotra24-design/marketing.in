import "server-only";

export type ServerEnv = { databaseUrl: string; sessionSecret: string; appUrl: string; secureCookies: boolean };

/** Reads required server settings. Returns a list of what is missing instead of throwing, so pages can explain it. */
export function readServerEnv(env: Record<string, string | undefined> = process.env): { ok: true; env: ServerEnv } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  if (!env.DATABASE_URL) missing.push("DATABASE_URL");
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) missing.push("SESSION_SECRET (32+ characters)");
  if (missing.length) return { ok: false, missing };
  const appUrl = env.APP_URL ?? "http://localhost:3000";
  return { ok: true, env: { databaseUrl: env.DATABASE_URL!, sessionSecret: env.SESSION_SECRET!, appUrl, secureCookies: appUrl.startsWith("https://") } };
}

/** True when a server-side secret for an integration is present. Never returns the value. */
export function hasEnv(...names: string[]) {
  return names.every((n) => Boolean(process.env[n] && process.env[n]!.trim()));
}
