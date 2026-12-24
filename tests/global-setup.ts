// Starts local PostgreSQL if needed and builds a clean `ranew_test` database from the migrations.
import { loadEnv } from "../scripts/lib/env";
import { recreate } from "../scripts/lib/dbadmin";
import { startLocalPostgres, type LocalPg } from "../scripts/lib/pg-local";

// RANEW_TEST_DB lets two test runs work side by side on the same local server without sharing a database.
export const TEST_DB = process.env.RANEW_TEST_DB ?? "ranew_test";
let local: LocalPg | null = null;

export async function setup() {
  loadEnv();
  local = await startLocalPostgres();
  await recreate(TEST_DB);
}

export async function teardown() {
  await local?.stop();
}
