import "server-only";

export type ServerEnv = { databaseUrl: string; sessionSecret: string; appUrl: string; secureCookies: boolean };

/** Reads required server settings. Returns a list of what is missing instead of throwing, so pages can explain it. */
export function readServerEnv(env: Record<string, string | undefined> = process.env): { ok: true; env: ServerEnv } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  if (!env.DATABASE_URL) missing.push("DATABASE_URL");
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) missing.push("SESSION_SECRET (32+ characters)");
  const appUrl = env.APP_URL ?? "http://localhost:3000";
  if (env.NODE_ENV === "production" && env.ALLOW_INSECURE_LOCAL !== "1") {
    // Refuse to run production with development defaults.
    if (env.SESSION_SECRET && /local-dev|change-me|example/i.test(env.SESSION_SECRET)) missing.push("SESSION_SECRET (development value used in production)");
    if (!appUrl.startsWith("https://")) missing.push("APP_URL (must be https:// in production)");
  }
  if (missing.length) return { ok: false, missing };
  return { ok: true, env: { databaseUrl: env.DATABASE_URL!, sessionSecret: env.SESSION_SECRET!, appUrl, secureCookies: appUrl.startsWith("https://") } };
}

/** True when a server-side secret for an integration is present. Never returns the value. */
export function hasEnv(...names: string[]) {
  return names.every((n) => Boolean(process.env[n] && process.env[n]!.trim()));
}
