// Fixtures for database tests. Fixture rows are created with the admin connection; every assertion
// about access runs through the real runtime role (ranew_app) with a real session token.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { withUser, type Tx } from "@/server/db";

export { withUser };
export const uuid = randomUUID;
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest();

let adminPool: pg.Pool | null = null;
export function admin(): pg.Pool {
  adminPool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL_ADMIN, max: 2, options: "-c role=ranew_owner" });
  return adminPool;
}
export async function closeAdmin() {
  await adminPool?.end();
  adminPool = null;
}

export interface TestUser { id: string; token: string; name: string }

export async function makeNeighbourhood(name = `Test ${randomBytes(3).toString("hex")}`, tz = "Asia/Singapore") {
  const a = admin();
  const id = (await a.query("insert into public.neighbourhoods (name, time_zone, is_demo) values ($1, $2, false) returning id", [name, tz])).rows[0].id as string;
  const zoneId = (await a.query("insert into public.zones (neighbourhood_id, name) values ($1, 'Central green') returning id", [id])).rows[0].id as string;
  return { id, zoneId };
}

let seq = 0;
const NAMES = ["Ana", "Bo", "Cy", "Dee", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jun", "Kai", "Lea", "Max", "Nia", "Oz", "Pia"];

export async function makeUser(opts: { nid?: string | null; role?: "member" | "moderator"; verification?: string; name?: string } = {}): Promise<TestUser> {
  const a = admin();
  const name = opts.name ?? `${NAMES[seq % NAMES.length]}${"abcdefghij"[Math.floor(seq / NAMES.length) % 10]}`;
  seq++;
  const email = `${randomBytes(6).toString("hex")}@test.invalid`;
  const id = (await a.query("insert into auth.users (email, password_hash) values ($1, 'x') returning id", [email])).rows[0].id as string;
  await a.query("insert into public.profiles (user_id, display_name) values ($1, $2)", [id, name]);
  if (opts.nid) {
    await a.query("insert into public.memberships (user_id, neighbourhood_id, role, verification) values ($1, $2, $3, $4)", [
      id, opts.nid, opts.role ?? "member", opts.verification ?? "unverified",
    ]);
  }
  const token = randomBytes(32).toString("base64url");
  await a.query("insert into auth.sessions (user_id, token_hash, expires_at) values ($1, $2, now() + interval '1 hour')", [id, sha(token)]);
  return { id, token, name };
}

export async function makeCat(nid: string, createdBy: string, name = "Biscuit", zoneId: string | null = null): Promise<string> {
  return (
    await admin().query("insert into public.cats (neighbourhood_id, name, zone_id, created_by) values ($1, $2, $3, $4) returning id", [nid, name, zoneId, createdBy])
  ).rows[0].id as string;
}

export const as = <T>(user: TestUser | null, fn: (tx: Tx) => Promise<T>) => withUser(user?.token ?? null, fn);

/** Expect a promise to reject with an AppError of the given code. */
export async function expectCode(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e) {
    const got = (e as { code?: string }).code;
    if (got !== code) throw new Error(`expected error code ${code}, got ${got}: ${(e as Error).message}`);
    return e as Error;
  }
  throw new Error(`expected error code ${code}, but the call succeeded`);
}
