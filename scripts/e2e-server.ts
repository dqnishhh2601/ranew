// Isolated instance for browser tests: its own database (ranew_e2e), storage folder and ports, freshly seeded
// with the demo fixture on every start. Requires a production build (`npm run build`). Started by Playwright.
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { ROOT, loadEnv, withDatabase } from "./lib/env";
import { recreate } from "./lib/dbadmin";
import { startLocalPostgres } from "./lib/pg-local";

loadEnv();
const DB = "ranew_e2e";
for (const k of ["DATABASE_URL_APP", "DATABASE_URL_AUTH", "DATABASE_URL_ADMIN"]) process.env[k] = withDatabase(process.env[k]!, DB);
Object.assign(process.env, {
  RANEW_DATABASE: DB, STORAGE_DIR: path.join(".data", "storage-e2e"), PORT: process.env.E2E_PORT ?? "3100", HOST: "127.0.0.1",
  APP_URL: `http://127.0.0.1:${process.env.E2E_PORT ?? "3100"}`, WORKER_URL: "http://127.0.0.1:8792", DEMO_MODE: "1", DEMO_PERSONA_LOGIN: "1", DEMO_FEED_CHECK_HOUR: "0", AI_WRITING: process.env.E2E_AI_WRITING === "1" ? "1" : "0", NODE_ENV: "production",
});
const tsx = path.join("node_modules", "tsx", "dist", "cli.mjs");

const local = await startLocalPostgres();
await recreate(DB);
rmSync(path.join(ROOT, ".data", "storage-e2e"), { recursive: true, force: true });
const seeded = spawnSync(process.execPath, [tsx, path.join("scripts", "seed.ts")], { cwd: ROOT, stdio: "inherit", env: process.env });
if (seeded.status !== 0) process.exit(seeded.status ?? 1);

const app = spawn(process.execPath, [tsx, path.join("scripts", "dev.ts"), "start"], { cwd: ROOT, stdio: "inherit", env: process.env });
const stop = async () => {
  app.kill();
  await local.stop();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
app.on("exit", (code) => void local.stop().then(() => process.exit(code ?? 0)));
