import path from "node:path";
import { loadEnv, withDatabase } from "../scripts/lib/env";

loadEnv();
for (const k of ["DATABASE_URL_APP", "DATABASE_URL_AUTH", "DATABASE_URL_ADMIN"]) {
  process.env[k] = withDatabase(process.env[k]!, process.env.RANEW_TEST_DB ?? "ranew_test");
}
process.env.STORAGE_DIR = path.join(".data", "storage-test");
process.env.DEMO_MODE = "1";
process.env.DEMO_PERSONA_LOGIN = "1";
