// Typed server boundary to PostgreSQL.
//   appPool  — role ranew_app: every user request. RLS on, owns nothing, identity proven by session token.
//   authPool — role ranew_auth: sign-in/sign-up/session functions and housekeeping only.
// There is deliberately no owner/service connection in the web process.
import pg from "pg";
import { fromDbError } from "@/lib/errors";

pg.types.setTypeParser(1700, (v) => Number(v)); // numeric → number (amounts are small)
pg.types.setTypeParser(20, (v) => Number(v)); // bigint counts

type Pools = { app?: pg.Pool; auth?: pg.Pool };
const g = globalThis as unknown as { __ranewPools?: Pools };
const pools: Pools = (g.__ranewPools ??= {});

function pool(kind: "app" | "auth"): pg.Pool {
  const existing = pools[kind];
  if (existing) return existing;
  const url = kind === "app" ? process.env.DATABASE_URL_APP : process.env.DATABASE_URL_AUTH;
  if (!url) throw new Error(`DATABASE_URL_${kind.toUpperCase()} is not set. Run \`npm run setup\`.`);
  const p = new pg.Pool({ connectionString: url, max: kind === "app" ? 10 : 3, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  p.on("error", () => {});
  pools[kind] = p;
  return p;
}

export interface Tx {
  rows<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string, params?: unknown[]): Promise<number>;
}

function wrap(client: pg.PoolClient): Tx {
  return {
    async rows<T>(sql: string, params?: unknown[]) {
      return (await client.query(sql, params)).rows as T[];
    },
    async one<T>(sql: string, params?: unknown[]) {
      return ((await client.query(sql, params)).rows[0] as T) ?? null;
    },
    async exec(sql: string, params?: unknown[]) {
      return (await client.query(sql, params)).rowCount ?? 0;
    },
  };
}

/**
 * Run `fn` in one transaction as the signed-in user identified by `token`.
 * The token is only ever placed in a transaction-local setting; the database resolves it to a user.
 */
export async function withUser<T>(token: string | null | undefined, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool("app").connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.session_token', $1, true)", [token ?? ""]);
    const out = await fn(wrap(client));
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw fromDbError(e);
  } finally {
    client.release();
  }
}

/** Sign-in pool: only auth.* functions are executable here. */
export async function withAuth<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool("auth").connect();
  try {
    return await fn(wrap(client));
  } catch (e) {
    throw fromDbError(e);
  } finally {
    client.release();
  }
}

export async function closePools(): Promise<void> {
  await Promise.all([pools.app?.end(), pools.auth?.end()]);
  pools.app = undefined;
  pools.auth = undefined;
}
