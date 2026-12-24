// npm run db:seed        — load the fictional demo (replaces existing demo data only)
// npm run demo:reset     — same, named for rehearsals; refuses to run unless DEMO_MODE=1
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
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
    let embed: ((jpeg: Buffer) => Promise<{ model: string; vector: number[] }>) | null = null;
    let cache: Record<string, { model: string; vector: number[] }> = {};
    let cacheFile: string | null = null;
    let dirty = false;
    if (!process.argv.includes("--no-embed")) {
      try {
        // same pipeline the app uses at query time: detect the cat, crop, embed
        const { analyseImage, MODELS } = await import("../worker/models");
        // Embeddings of the bundled demo photos are cached by content hash and model version, so a demo reset
        // takes seconds instead of minutes. Delete .data/seed-embeddings-*.json to recompute.
        cacheFile = path.join(".data", `seed-embeddings-${MODELS.embed.version}.json`);
        if (existsSync(cacheFile)) cache = JSON.parse(readFileSync(cacheFile, "utf8"));
        embed = async (jpeg: Buffer) => {
          const key = createHash("sha256").update(jpeg).digest("hex");
          cache[key] ??= ((dirty = true), (await analyseImage(jpeg)).embedding);
          return cache[key];
        };
      } catch (e) {
        console.warn(`[seed] image encoder unavailable (${(e as Error).message}); photos will be seeded without embeddings`);
      }
    }
    const hour = process.env.DEMO_FEED_CHECK_HOUR;
    await seedDemo(database, { embed, feedCheckHour: hour ? Number(hour) : undefined, log: (m) => console.log(`[seed] ${m}`) });
    if (dirty && cacheFile) writeFileSync(cacheFile, JSON.stringify(cache));
  } finally {
    await local?.stop();
  }
}

main().then(() => process.exit(0)).catch((e) => {
  console.error(`[seed] ${e.message}`);
  process.exit(1);
});
