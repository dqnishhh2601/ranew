// Operator tasks that must NOT be reachable from the web app. Uses the admin connection, so run it only
// from a trusted shell. Nothing here reads or prints confidential report content.
//
//   npm run admin -- neighbourhood "Maple Walk" Asia/Singapore      create a neighbourhood
//   npm run admin -- invite "Maple Walk" [uses] [days]              print a new invite code (shown once, stored hashed)
//   npm run admin -- moderator someone@example.org                  make an existing active member a moderator
//   npm run admin -- unmoderator someone@example.org
//   npm run admin -- sweep                                          purge expired private uploads and orphaned files
import { createHash, randomBytes } from "node:crypto";
import { loadEnv } from "./lib/env";
import { adminClient, defaultDatabase, isLocalDatabase } from "./lib/dbadmin";
import { startLocalPostgres } from "./lib/pg-local";

loadEnv();
const [cmd, ...args] = process.argv.slice(2);
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest();

async function main() {
  const local = isLocalDatabase() ? await startLocalPostgres() : null;
  const c = await adminClient(process.env.RANEW_DATABASE ?? defaultDatabase());
  try {
    await c.query("set role ranew_owner");
    if (cmd === "neighbourhood") {
      const [name, tz = "Asia/Singapore"] = args;
      if (!name) throw new Error('usage: neighbourhood "<name>" [IANA time zone]');
      new Intl.DateTimeFormat("en", { timeZone: tz }); // throws on an unknown zone
      const r = await c.query("insert into public.neighbourhoods (name, time_zone, is_demo) values ($1, $2, false) returning id", [name, tz]);
      console.log(`Created "${name}" (${tz}) ${r.rows[0].id}`);
    } else if (cmd === "invite") {
      const [name, uses = "25", days = "30"] = args;
      const n = await c.query("select id from public.neighbourhoods where name = $1", [name]);
      if (n.rowCount !== 1) throw new Error(`No single neighbourhood named "${name}"`);
      const code = `${randomBytes(3).toString("hex")}-${randomBytes(3).toString("hex")}`.toUpperCase();
      await c.query("insert into public.invites (code_hash, neighbourhood_id, label, max_uses, expires_at) values ($1, $2, 'operator', $3, now() + make_interval(days => $4))",
        [sha(code), n.rows[0].id, Number(uses), Number(days)]);
      console.log(`Invite for "${name}": ${code}  (${uses} uses, ${days} days). Share it privately; it is not stored in readable form.`);
    } else if (cmd === "moderator" || cmd === "unmoderator") {
      const [email] = args;
      if (!email) throw new Error(`usage: ${cmd} <email>`);
      const role = cmd === "moderator" ? "moderator" : "member";
      const r = await c.query(
        `update public.memberships m set role = $2, updated_at = now() from auth.users u
          where u.id = m.user_id and lower(u.email) = lower($1) and m.status = 'active' returning m.id, m.neighbourhood_id, m.user_id`, [email, role]);
      if (r.rowCount !== 1) throw new Error("No active membership for that email.");
      await c.query("insert into public.audit_events (neighbourhood_id, actor_id, action, subject_type, subject_id, detail) values ($1, null, $2, 'membership', $3, '{\"by\":\"operator\"}')",
        [r.rows[0].neighbourhood_id, `role.${role}`, r.rows[0].id]);
      console.log(`Role set to ${role}.`);
    } else if (cmd === "sweep") {
      const { sweep } = await import("../src/server/housekeeping");
      const { closePools } = await import("../src/server/db");
      console.log(await sweep());
      await closePools();
    } else {
      console.log("Commands: neighbourhood, invite, moderator, unmoderator, sweep (see the top of scripts/admin.ts)");
      process.exitCode = cmd ? 1 : 0;
    }
  } finally {
    await c.end();
    await local?.stop();
  }
}
main().catch((e) => {
  console.error(`[admin] ${(e as Error).message}`);
  process.exit(1);
});
