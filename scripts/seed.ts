// npm run db:seed        — load the fictional demo (replaces existing demo data only)
// npm run demo:reset     — same, named for rehearsals; refuses to run unless DEMO_MODE=1
import { loadEnv } from "./lib/env";
import { bootstrap, defaultDatabase, isLocalDatabase, migrate } from "./lib/dbadmin";
import { startLocalPostgres } from "./lib/pg-local";
import { seedDemo } from "./lib/seed-demo";

loadEnv();

async function main() {
  if (process.env.DEMO_MODE !== "1") throw new Error("Demo seed/reset only runs with DEMO_MODE=1.");
  const database = process.env.RANEW_DATABASE ?? defaultDatabase();
  const local = isLocalDatabase() ? await startLocalPostgres() : null;
  try {
    await bootstrap(database);
    await migrate(database);
    let embed = null;
    if (!process.argv.includes("--no-embed")) {
      try {
        // same pipeline the app uses at query time: detect the cat, crop, embed
        const { analyseImage } = await import("../worker/models");
        embed = async (jpeg: Buffer) => (await analyseImage(jpeg)).embedding;
      } catch (e) {
        console.warn(`[seed] image encoder unavailable (${(e as Error).message}); photos will be seeded without embeddings`);
      }
    }
    await seedDemo(database, { embed, log: (m) => console.log(`[seed] ${m}`) });
  } finally {
    await local?.stop();
  }
}

main().then(() => process.exit(0)).catch((e) => {
  console.error(`[seed] ${e.message}`);
  process.exit(1);
});
