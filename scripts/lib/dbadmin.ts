// Trusted administrative database operations: role bootstrap, migrations, drop/recreate.
// Uses DATABASE_URL_ADMIN, which only scripts can read.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { ROOT, databaseName, need, withDatabase } from "./env";

export function adminUrl(database?: string): string {
  const url = need("DATABASE_URL_ADMIN");
  return database ? withDatabase(url, database) : url;
}

export async function adminClient(database?: string): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: adminUrl(database) });
  await c.connect();
  return c;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
export function isLocalDatabase(): boolean {
  return LOCAL_HOSTS.has(new URL(need("DATABASE_URL_ADMIN")).hostname);
}

/** Create the three roles and the database if missing. Idempotent. */
export async function bootstrap(database: string): Promise<void> {
  const c = await adminClient("postgres");
  try {
    for (const role of ["ranew_owner", "ranew_app", "ranew_auth"]) {
      const { rowCount } = await c.query("select 1 from pg_roles where rolname = $1", [role]);
      if (!rowCount) await c.query(`create role ${role}`);
    }
    // ranew_owner owns objects but cannot log in. The two runtime roles can log in and nothing else.
    await c.query("alter role ranew_owner nologin nosuperuser nocreatedb nocreaterole nobypassrls");
    for (const [role, pw] of [["ranew_app", need("RANEW_APP_PASSWORD")], ["ranew_auth", need("RANEW_AUTH_PASSWORD")]] as const) {
      await c.query(`alter role ${role} login nosuperuser nocreatedb nocreaterole nobypassrls noinherit password ${c.escapeLiteral(pw)}`);
    }
    const { rowCount } = await c.query("select 1 from pg_database where datname = $1", [database]);
    if (!rowCount) await c.query(`create database ${c.escapeIdentifier(database)} owner ranew_owner`);
    await c.query(`revoke all on database ${c.escapeIdentifier(database)} from public`);
    await c.query(`grant connect on database ${c.escapeIdentifier(database)} to ranew_app, ranew_auth`);
  } finally {
    await c.end();
  }
  const d = await adminClient(database);
  try {
    await d.query("alter schema public owner to ranew_owner");
  } finally {
    await d.end();
  }
}

export async function migrate(database: string, log: (m: string) => void = () => {}): Promise<string[]> {
  const dir = path.join(ROOT, "db", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const c = await adminClient(database);
  const applied: string[] = [];
  try {
    await c.query("set role ranew_owner");
    await c.query("create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const done = new Set((await c.query("select name from public.schema_migrations")).rows.map((r) => r.name as string));
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = readFileSync(path.join(dir, f), "utf8");
      await c.query("begin");
      try {
        await c.query(sql);
        await c.query("insert into public.schema_migrations (name) values ($1)", [f]);
        await c.query("commit");
      } catch (e) {
        await c.query("rollback");
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
      applied.push(f);
      log(`applied ${f}`);
    }
  } finally {
    await c.end();
  }
  return applied;
}

export async function dropDatabase(database: string): Promise<void> {
  if (!isLocalDatabase()) throw new Error("Refusing to drop a non-local database.");
  const c = await adminClient("postgres");
  try {
    await c.query(`drop database if exists ${c.escapeIdentifier(database)} with (force)`);
  } finally {
    await c.end();
  }
}

/** Fresh database: drop, create, migrate. Local databases only. */
export async function recreate(database: string): Promise<void> {
  await dropDatabase(database);
  await bootstrap(database);
  await migrate(database);
}

export function defaultDatabase(): string {
  return databaseName(need("DATABASE_URL_ADMIN"));
}
