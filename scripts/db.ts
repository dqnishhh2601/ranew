// npm run db:start | db:migrate | db:reset
import { loadEnv } from "./lib/env";
import { bootstrap, defaultDatabase, isLocalDatabase, migrate, recreate } from "./lib/dbadmin";
import { startLocalPostgres } from "./lib/pg-local";

loadEnv();
const cmd = process.argv[2] ?? "migrate";
const database = defaultDatabase();

async function main() {
  const local = isLocalDatabase() ? await startLocalPostgres() : null;
  try {
    if (cmd === "migrate" || cmd === "start") {
      await bootstrap(database);
      const applied = await migrate(database, (m) => console.log(`[db] ${m}`));
      console.log(`[db] ${database}: ${applied.length ? `${applied.length} migration(s) applied` : "up to date"}`);
    } else if (cmd === "reset") {
      if (process.env.DEMO_MODE !== "1") throw new Error("db:reset only runs with DEMO_MODE=1 on a local database.");
      await recreate(database);
      console.log(`[db] ${database}: dropped, recreated and migrated. Run \`npm run db:seed\` next.`);
    } else {
      throw new Error(`Unknown command ${cmd}`);
    }
    if (cmd === "start" && local?.started) {
      console.log("[db] PostgreSQL running on 127.0.0.1:" + process.env.LOCAL_PG_PORT + " — Ctrl+C to stop");
      await new Promise<void>((resolve) => {
        process.on("SIGINT", resolve);
        process.on("SIGTERM", resolve);
      });
    }
  } finally {
    await local?.stop();
  }
}

main().catch((e) => {
  console.error(`[db] ${e.message}`);
  process.exit(1);
});
