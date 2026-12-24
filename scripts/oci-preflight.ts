// Oracle Always Free preflight. Run BEFORE creating, resizing or replacing anything in the tenancy.
//
//   npx tsx scripts/oci-preflight.ts <input.json> [--now 2026-12-24T03:00:00Z] [--max-usage-age-hours 24]
//                                    [--max-limits-age-days 31] [--json] [--out <file>]
//
// The input file is filled in by a person from the console (see docs/deploy-oracle.md, "Preflight").
// Exit status: 0 = proceed; 2 = abort (something is unknown, stale, billable, not eligible or over an
// allowance); 1 = the input could not be read. This script makes no network request and changes nothing.
import { readFileSync, writeFileSync } from "node:fs";
import { evaluatePreflight, exitCodeFor, formatReport, type PreflightInput } from "./lib/oci-budget";

function usage(message: string): never {
  console.error(`[oci-preflight] ${message}`);
  console.error("usage: tsx scripts/oci-preflight.ts <input.json> [--now <ISO time>] [--max-usage-age-hours N] [--max-limits-age-days N] [--json] [--out <file>]");
  process.exit(1);
}

const args = process.argv.slice(2);
let file: string | null = null, nowText: string | null = null, out: string | null = null, asJson = false;
let maxUsageAgeHours: number | undefined, maxLimitsAgeDays: number | undefined;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const value = () => args[++i] ?? usage(`${a} needs a value`);
  if (a === "--now") nowText = value();
  else if (a === "--out") out = value();
  else if (a === "--json") asJson = true;
  else if (a === "--max-usage-age-hours") maxUsageAgeHours = Number(value());
  else if (a === "--max-limits-age-days") maxLimitsAgeDays = Number(value());
  else if (a.startsWith("--")) usage(`unknown option ${a}`);
  else if (file) usage("give one input file");
  else file = a;
}
if (!file) usage("no input file given");
for (const [name, n] of [["--max-usage-age-hours", maxUsageAgeHours], ["--max-limits-age-days", maxLimitsAgeDays]] as const) {
  if (n !== undefined && !(Number.isFinite(n) && n > 0)) usage(`${name} must be a positive number`);
}
const now = nowText ? new Date(nowText) : new Date();
if (Number.isNaN(now.getTime())) usage(`--now "${nowText}" is not a time`);

let input: PreflightInput;
try {
  input = JSON.parse(readFileSync(file, "utf8")) as PreflightInput;
} catch (e) {
  usage(`cannot read ${file}: ${(e as Error).message}`);
}
if (!input || typeof input !== "object" || input.schemaVersion !== 1) usage("the input is not a schemaVersion 1 preflight file");

const result = evaluatePreflight(input, { now, maxUsageAgeHours, maxLimitsAgeDays });
const text = asJson ? JSON.stringify(result, null, 2) : formatReport(result);
if (out) writeFileSync(out, `${text}\n`);
console.log(text);
process.exit(exitCodeFor(result));
