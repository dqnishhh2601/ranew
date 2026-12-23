// npm run setup — one command from a fresh clone to a seeded local demo.
import { ensureEnvFiles, loadEnv } from "./lib/env";

const created = ensureEnvFiles();
loadEnv();
console.log(created ? "[setup] wrote .env.local and .env.admin.local with fresh local secrets" : "[setup] env files already present");

const { bootstrap, defaultDatabase, isLocalDatabase, migrate } = await import("./lib/dbadmin");
const { startLocalPostgres } = await import("./lib/pg-local");
const local = isLocalDatabase() ? await startLocalPostgres() : null;
try {
  const database = defaultDatabase();
  await bootstrap(database);
  const applied = await migrate(database);
  console.log(`[setup] database "${database}" ready (${applied.length} migration(s) applied)`);
} finally {
  await local?.stop();
}
console.log("[setup] next: npm run models:pull   (optional, downloads the local AI models)");
console.log("[setup]       npm run db:seed       (loads the fictional demo)");
console.log("[setup]       npm run dev");
