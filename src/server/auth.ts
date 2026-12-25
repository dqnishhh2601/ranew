// Real authentication on PostgreSQL: scrypt password hashes, opaque random session tokens stored
// only as SHA-256 hashes, throttled sign-in, single-use recovery tokens.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { AppError } from "@/lib/errors";
import { withAuth } from "./db";

const N = 16384, R = 8, P = 1, KEYLEN = 64;

export function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P }, (err, key) =>
      err ? reject(err) : resolve(`scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`),
    ),
  );
}

export function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt") return Promise.resolve(false);
  const expected = Buffer.from(hashB64, "base64");
  return new Promise((resolve) =>
    scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, { N: +n, r: +r, p: +p }, (err, key) =>
      resolve(!err && key.length === expected.length && timingSafeEqual(key, expected)),
    ),
  );
}

// Burned when the email is unknown so response time does not reveal whether an account exists.
const DUMMY = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(KEYLEN).toString("base64");

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest();
const newToken = () => randomBytes(32).toString("base64url");
const ttlHours = () => Math.max(1, Number(process.env.SESSION_TTL_HOURS ?? 12));

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const NAME_RE = /^\p{L}[\p{L} .'-]{1,23}$/u;

export type Session = { token: string; expiresAt: Date };

async function createSession(userId: string): Promise<Session> {
  const token = newToken();
  const row = await withAuth((tx) =>
    tx.one<{ exp: Date }>("select auth.create_session($1, $2, $3) as exp", [userId, sha256(token), ttlHours()]),
  );
  return { token, expiresAt: row!.exp };
}

export async function signUp(email: string, password: string, displayName: string): Promise<Session> {
  email = email.trim().toLowerCase();
  displayName = displayName.trim();
  if (!EMAIL_RE.test(email) || email.length > 254) throw new AppError("invalid", "Enter a valid email address.");
  if (password.length < 10 || password.length > 200) throw new AppError("invalid", "Use a password of at least 10 characters.");
  if (!NAME_RE.test(displayName)) throw new AppError("invalid", "Choose a display name of 2–24 letters. It's what neighbours will see.");
  const hash = await hashPassword(password);
  const row = await withAuth((tx) => tx.one<{ id: string | null }>("select auth.create_user($1, $2, $3) as id", [email, hash, displayName]));
  if (!row?.id) throw new AppError("conflict", "We couldn't create that account. If you already have one, sign in or reset your password.");
  return createSession(row.id);
}

export async function signIn(email: string, password: string): Promise<Session> {
  email = email.trim().toLowerCase();
  const key = sha256(`login:${email}`);
  const generic = new AppError("invalid", "That email and password don't match.");
  const allowed = await withAuth((tx) => tx.one<{ ok: boolean }>("select auth.login_allowed($1) as ok", [key]));
  if (!allowed?.ok) throw new AppError("rate_limited", "Too many attempts. Wait 15 minutes, or reset your password.");
  const row = await withAuth((tx) => tx.one<{ user_id: string; password_hash: string }>("select * from auth.get_login($1)", [email]));
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY);
  await withAuth((tx) => tx.exec("select auth.record_login($1, $2)", [key, ok && !!row]));
  if (!ok || !row) throw generic;
  return createSession(row.user_id);
}

export async function signOut(token: string | null | undefined): Promise<void> {
  if (token) await withAuth((tx) => tx.exec("select auth.revoke_session($1)", [sha256(token)]));
}

export const DEMO_PERSONAS = [
  { key: "aisha", email: "aisha@demo.ranew.test", name: "Aisha", blurb: "Verified caretaker", primary: true },
  { key: "ben", email: "ben@demo.ranew.test", name: "Ben", blurb: "New neighbour", primary: true },
  { key: "mei", email: "mei@demo.ranew.test", name: "Mei", blurb: "Moderator and verified caretaker", primary: true },
  { key: "chitra", email: "chitra@demo.ranew.test", name: "Chitra", blurb: "Caretaker, not yet verified", primary: false },
  { key: "devi", email: "devi@demo.ranew.test", name: "Devi", blurb: "Moderator, not verified", primary: false },
  { key: "omar", email: "omar@demo.ranew.test", name: "Omar", blurb: "Moderator in a different neighbourhood", primary: false },
] as const;

export function demoEnabled(): boolean {
  return process.env.DEMO_MODE === "1";
}

/**
 * One-tap sign-in as a named demo persona (including moderators). This is a testing aid for the team and the
 * automated tests, reachable only at /demo-accounts and only when DEMO_PERSONA_LOGIN=1. It is off by default,
 * so a public demo never offers a button that grants privileges: visitors use the guest session instead.
 */
export function personaLoginEnabled(): boolean {
  return demoEnabled() && process.env.DEMO_PERSONA_LOGIN === "1";
}

/** A guest and its sandbox live for seven days unless GUEST_TTL_HOURS says less. The database caps it at 168 hours too. */
export const GUEST_TTL_HOURS = 168;
export function guestTtlHours(): number {
  const n = Number(process.env.GUEST_TTL_HOURS ?? GUEST_TTL_HOURS);
  return Math.min(GUEST_TTL_HOURS, Math.max(1, Number.isFinite(n) ? Math.floor(n) : GUEST_TTL_HOURS));
}

/**
 * Guest: a server-issued, expiring identity confined by the database to the fictional Yishun data, with a
 * private sandbox for practice logs. Nothing a guest does is visible to anyone else or ever becomes a real record.
 * The returned `expiresAt` is the database's own expiry for the guest. The session cookie is set to expire at that
 * same moment (see guestAction), so the cookie, the session and the sandbox all end together.
 */
export async function guestSignIn(): Promise<Session> {
  if (!demoEnabled()) throw new AppError("forbidden", "Guest access is switched off here.");
  const token = newToken();
  const ttl = guestTtlHours();
  const maxLive = Math.max(1, Number(process.env.GUEST_MAX_LIVE ?? 300));
  const row = await withAuth((tx) => tx.one<{ exp: Date | null }>("select auth.create_guest($1, $2, $3) as exp", [sha256(token), ttl, maxLive]));
  if (!row?.exp) throw new AppError("unavailable", "The demo is busy or not loaded right now. Try again in a few minutes.");
  return { token, expiresAt: row.exp };
}

/** Demo sign-in goes through the same session machinery; it only works for seeded is_demo accounts. */
export async function demoSignIn(personaKey: string): Promise<Session> {
  if (!personaLoginEnabled()) throw new AppError("forbidden", "The demo is switched off here.");
  const persona = DEMO_PERSONAS.find((p) => p.key === personaKey);
  if (!persona) throw new AppError("invalid", "Unknown demo account.");
  const row = await withAuth((tx) => tx.one<{ id: string | null }>("select auth.demo_user($1) as id", [persona.email]));
  if (!row?.id) throw new AppError("unavailable", "Demo data isn't loaded. Run `npm run db:seed`.");
  return createSession(row.id);
}

/**
 * Recovery. There is no mail provider in this repository: in local/demo mode the link is appended to
 * .data/outbox.log (and never shown in the browser). A real deployment must plug a mailer in here.
 */
export async function requestRecovery(email: string): Promise<void> {
  email = email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return;
  const token = newToken();
  const row = await withAuth((tx) => tx.one<{ ok: boolean }>("select auth.create_recovery($1, $2) as ok", [email, sha256(token)]));
  if (!row?.ok) return;
  const link = `${process.env.APP_URL ?? "http://localhost:3000"}/reset?token=${token}`;
  try {
    const dir = path.resolve(process.cwd(), ".data");
    mkdirSync(dir, { recursive: true });
    appendFileSync(path.join(dir, "outbox.log"), `${new Date().toISOString()} password-reset link: ${link}\n`);
  } catch {
    /* no writable outbox: recovery delivery is unavailable until a mailer is configured */
  }
}

export async function resetPassword(token: string, password: string): Promise<void> {
  if (password.length < 10 || password.length > 200) throw new AppError("invalid", "Use a password of at least 10 characters.");
  const hash = await hashPassword(password);
  const row = await withAuth((tx) => tx.one<{ ok: boolean }>("select auth.consume_recovery($1, $2) as ok", [sha256(token), hash]));
  if (!row?.ok) throw new AppError("invalid", "That reset link has expired or was already used. Request a new one.");
}
