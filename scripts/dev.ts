// npm run dev — local PostgreSQL + migrations + demo seed (first run) + inference worker + Next.js dev server.
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { ROOT, loadEnv } from "./lib/env";
import { adminClient, bootstrap, defaultDatabase, isLocalDatabase, migrate } from "./lib/dbadmin";
import { startLocalPostgres } from "./lib/pg-local";

loadEnv();
const mode = process.argv[2] === "start" ? "start" : "dev";
const port = process.env.PORT ?? "3000";

async function main() {
  const database = process.env.RANEW_DATABASE ?? defaultDatabase();
  const local = isLocalDatabase() ? await startLocalPostgres() : null;
  await bootstrap(database);
  const applied = await migrate(database, (m) => console.log(`[db] ${m}`));
  if (applied.length) console.log(`[db] ${applied.length} migration(s) applied`);

  if (process.env.DEMO_MODE === "1") {
    const c = await adminClient(database);
    const { rows } = await c.query("select count(*)::int as n from public.neighbourhoods where is_demo");
    await c.end();
    if (rows[0].n === 0) console.log("[demo] No demo data yet. In another terminal run: npm run db:seed");
  }

  const children: ChildProcess[] = [];
  const run = (label: string, cmd: string, args: string[]) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: "inherit", env: { NEXT_TELEMETRY_DISABLED: "1", ...process.env } });
    child.on("exit", (code) => {
      if (label === "next") void shutdown(code ?? 0);
      else console.log(`[${label}] exited (${code}). The app keeps working with manual fallbacks.`);
    });
    children.push(child);
  };
  let closing = false;
  const shutdown = async (code: number) => {
    if (closing) return;
    closing = true;
    for (const ch of children) ch.kill();
    await local?.stop();
    process.exit(code);
  };
  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));

  if (process.env.AI_PROVIDER !== "off" && !process.argv.includes("--no-worker")) {
    run("worker", process.execPath, [path.join("node_modules", "tsx", "dist", "cli.mjs"), path.join("worker", "server.ts")]);
  }
  // Bound to this machine only by default; set HOST=0.0.0.0 deliberately to test from a phone on the same network.
  run("next", process.execPath, [path.join("node_modules", "next", "dist", "bin", "next"), mode, "-p", port, "-H", process.env.HOST ?? "127.0.0.1"]);
}

main().catch((e) => {
  console.error(`[dev] ${e.message}`);
  process.exit(1);
});
