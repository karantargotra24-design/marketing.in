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

type Env = Record<string, string | undefined>;

/**
 * Netlify's AI Gateway (on by default on credit-based plans, Free included) injects provider credentials into every function:
 * ANTHROPIC_API_KEY plus ANTHROPIC_BASE_URL pointing at <site>/.netlify/ai. Calls through it are billed to the Netlify team's
 * credits, which on the Free plan also pay for hosting, so injected gateway credentials are ignored unless
 * ALLOW_NETLIFY_AI_GATEWAY=1. A key the owner sets is used as before: Netlify never overrides a key set on the project or team.
 */
const GATEWAY_VARS = [["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"]] as const;
export const isAiGatewayUrl = (url?: string) => /\/\.netlify\/ai(\/|$)/.test(url ?? "");
export function withoutAiGateway(env: Env = process.env): Env {
  if (env.ALLOW_NETLIFY_AI_GATEWAY === "1" || !GATEWAY_VARS.some(([, base]) => isAiGatewayUrl(env[base]))) return env;
  const own: Env = { ...env };
  for (const [key, base] of GATEWAY_VARS) if (isAiGatewayUrl(env[base])) { delete own[key]; delete own[base]; }
  return own;
}

/** True when a server-side secret for an integration is present. Never returns the value. */
export function hasEnv(...names: string[]) {
  const env = withoutAiGateway();
  return names.every((n) => Boolean(env[n]?.trim()));
}
