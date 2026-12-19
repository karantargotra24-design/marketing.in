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
    // Never pipeline: Supabase's pooler (Supavisor before 2.10) can hang on pipelined queries in transaction mode.
    // Pages get their speed from fewer statements and parallel connections instead.
    max_pipeline: Number(process.env.DATABASE_MAX_PIPELINE ?? 1),
    connect_timeout: Number(process.env.DATABASE_CONNECT_TIMEOUT ?? 10), // seconds; fail fast instead of hanging requests
    idle_timeout: 60, // seconds; release idle pooled connections (the pooler may drop them anyway)
    onnotice: () => {},
    types: { numeric: parseNum },
  }) as unknown as Sql;
  globalForSql.__scapeSql = sql;
  return sql;
}

/** Parameters with a declared type. With prepare:false postgres.js first asks the server for the types of untyped
 *  parameters, an extra network round trip per statement; typing them skips it. Use on the hot path (every page). */
export const OID = { text: 25, uuid: 2950, textArray: 1009 } as const;

/**
 * Runs queries AS the signed-in user: switches to the "authenticated" role and sets the JWT claims,
 * so every Row Level Security policy applies exactly as it would through Supabase's API.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  // The role and the claims are set by ONE statement without parameters (a parameterised statement costs an extra
  // network round trip to describe it, and the database is far from the app servers). That is safe only because the
  // id is checked to be a UUID first, so the literal can hold nothing but hex digits and dashes.
  if (!UUID.test(userId)) throw new Error("asUser: invalid user id");
  const claims = JSON.stringify({ sub: userId.toLowerCase(), role: "authenticated" });
  return db().begin(async (tx) => {
    await tx.unsafe(`select set_config('role', 'authenticated', true), set_config('request.jwt.claims', '${claims}', true)`);
    return fn(tx as unknown as Tx);
  }) as Promise<T>;
}

/** Privileged access for login, inbound webhooks and the automation engine. Callers MUST scope by agency/client. */
export async function asSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin((tx) => fn(tx as unknown as Tx)) as Promise<T>;
}
