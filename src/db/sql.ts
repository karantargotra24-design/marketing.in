import "server-only";
import postgres from "postgres";
import { readServerEnv } from "@/lib/env";

export type Tx = postgres.TransactionSql<Record<string, never>>;
export type Sql = postgres.Sql<Record<string, never>>;

const globalForSql = globalThis as unknown as { __scapeSql?: Sql };

/** One shared connection pool. Numbers come back as JS numbers (amounts are small enough for this). */
export function db(): Sql {
  if (globalForSql.__scapeSql) return globalForSql.__scapeSql;
  const r = readServerEnv();
  if (!r.ok) throw new Error(`Server is not configured: missing ${r.missing.join(", ")}`);
  const parseNum = { to: 0, from: [20, 1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) };
  const sql = postgres(r.env.databaseUrl, {
    max: Number(process.env.DATABASE_POOL_MAX ?? 8),
    prepare: false, // compatible with Supabase's transaction pooler
    connect_timeout: Number(process.env.DATABASE_CONNECT_TIMEOUT ?? 10), // seconds; fail fast instead of hanging requests
    idle_timeout: 60, // seconds; release idle pooled connections (the pooler may drop them anyway)
    onnotice: () => {},
    types: { numeric: parseNum },
  }) as unknown as Sql;
  globalForSql.__scapeSql = sql;
  return sql;
}

/**
 * Runs queries AS the signed-in user: switches to the "authenticated" role and sets the JWT claims,
 * so every Row Level Security policy applies exactly as it would through Supabase's API.
 */
export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    await tx.unsafe("set local role authenticated");
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true)`;
    return fn(tx as unknown as Tx);
  }) as Promise<T>;
}

/** Privileged access for login, inbound webhooks and the automation engine. Callers MUST scope by agency/client. */
export async function asSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin((tx) => fn(tx as unknown as Tx)) as Promise<T>;
}
