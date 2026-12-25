// One command that runs every release check and says plainly what passed, failed or was not run.
//
//   npm run verify              everything (type check, lint, unit, database, assets, build, bundle scan, browser tests,
//                               then the browser tests that need the game and guest uploads switched off)
//   npm run verify -- --no-e2e  the fast half; exits non-zero and says INCOMPLETE, because skipped checks are not passes
//
// It writes docs/evidence/release/verify.json: the command, exit status, counts and duration of every step, and the
// commit it ran against. No output of the steps themselves is copied there (it can hold machine paths).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/env";

interface Step {
  id: string;
  what: string;
  cmd: string[];
  /** Reads the step's machine-readable result and returns counts; throws if the result is missing or shows skipped tests. */
  counts?: () => { passed: number; failed: number; skipped: number };
  slow?: boolean;
  env?: Record<string, string>;
}

const noE2e = process.argv.includes("--no-e2e");
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const tmp = path.join(ROOT, ".data", "verify");
mkdirSync(tmp, { recursive: true });
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

function vitestCounts(file: string) {
  return () => {
    const r = JSON.parse(readFileSync(path.join(tmp, file), "utf8")) as { numPassedTests: number; numFailedTests: number; numPendingTests: number; numTodoTests: number };
    return { passed: r.numPassedTests, failed: r.numFailedTests, skipped: r.numPendingTests + r.numTodoTests };
  };
}

function playwrightCounts(file = "e2e-results.json") {
  const r = JSON.parse(readFileSync(path.join(ROOT, ".data", file), "utf8")) as { stats: { expected: number; unexpected: number; skipped: number; flaky: number } };
  return { passed: r.stats.expected, failed: r.stats.unexpected + r.stats.flaky, skipped: r.stats.skipped };
}

const STEPS: Step[] = [
  { id: "types", what: "TypeScript, strict", cmd: [npx, "tsc", "--noEmit"] },
  { id: "lint", what: "ESLint, no warnings allowed", cmd: [npx, "eslint", "src", "e2e", "scripts", "tests", "worker", "eval", "--max-warnings", "0"] },
  { id: "unit", what: "Unit tests (status rules, map maths, image pipeline, AI guards, Fieldbook rules, cost calculator, load statistics)",
    cmd: [npx, "vitest", "run", "-c", "vitest.pure.config.mts", "tests/unit", "--reporter=json", `--outputFile=${path.join(tmp, "unit.json")}`], counts: vitestCounts("unit.json") },
  { id: "db", what: "Database tests through the runtime role (permissions, guest sandbox, map payload, Fieldbook, reports, merge)",
    cmd: [npx, "vitest", "run", "tests/db", "--reporter=json", `--outputFile=${path.join(tmp, "db.json")}`], counts: vitestCounts("db.json") },
  { id: "photos", what: "Team photo masters exist and carry no EXIF, XMP or IPTC", cmd: [npx, "tsx", "scripts/ingest-team-photos.ts", "--check"] },
  { id: "map", what: "Map drawing is present, attributed and holds no cat data", cmd: [npx, "tsx", "scripts/map/check.ts"] },
  { id: "reid", what: "Recognition release test: frozen split, thresholds and gates re-checked from the recorded results", cmd: [npx, "tsx", "eval/reid/tools/check-gates.ts"] },
  { id: "build", what: "Production build", cmd: [npx, "next", "build"], slow: true },
  { id: "bundle", what: "No secrets or server-only code in what the browser receives", cmd: [npx, "tsx", "scripts/scan-bundle.ts"] },
  { id: "e2e", what: "Browser tests, Chromium then WebKit, against the production build with a freshly seeded database",
    cmd: [npx, "playwright", "test"], counts: () => playwrightCounts(), slow: true },
  { id: "e2e-off", what: "Browser tests again with the game switched off (FIELDBOOK=0: entry, Home, core care, community, and the game-off check), then with guest uploads switched off (GUEST_SCAN=0)",
    cmd: [npx, "tsx", "scripts/e2e-off.ts"], counts: () => { const a = playwrightCounts("e2e-off-results.json"), b = playwrightCounts("e2e-scan-off-results.json"); return { passed: a.passed + b.passed, failed: a.failed + b.failed, skipped: a.skipped + b.skipped }; }, slow: true },
  { id: "checklist", what: "docs/release-checklist.md: every row marked Passed names tests that ran and passed, and its evidence files exist",
    cmd: [npx, "tsx", "scripts/check-checklist.ts"] },
];

const git = (args: string[]) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8" }).stdout.trim();
const commit = git(["rev-parse", "--short", "HEAD"]);
const dirty = git(["status", "--porcelain"]).length > 0;

interface Result { id: string; what: string; command: string; status: "passed" | "failed" | "not run"; exit: number | null; seconds: number; passed?: number; failed?: number; skipped?: number; note?: string }
const results: Result[] = [];
let stop = false;

for (const step of STEPS) {
  const command = step.cmd.map((c) => c.replace(/\.cmd$/, "").replace(tmp, ".data/verify").replaceAll("\\", "/")).join(" ");
  const base: Result = { id: step.id, what: step.what, command, status: "not run", exit: null, seconds: 0 };
  if ((only && !only.includes(step.id)) || (noE2e && (step.id === "e2e" || step.id === "e2e-off"))) { results.push({ ...base, note: "left out by a command-line flag" }); continue; }
  if (step.id === "checklist" && results.some((r) => r.id === "e2e" && r.status === "not run")) { results.push({ ...base, note: "needs the browser test results" }); continue; }
  if (stop && (step.id === "bundle" || step.id === "e2e" || step.id === "e2e-off")) { results.push({ ...base, note: "an earlier step it depends on failed" }); continue; }
  if (step.id === "reid" && !existsSync(path.join(ROOT, "eval", "reid", "tools", "check-gates.ts"))) { results.push({ ...base, note: "eval/reid/tools/check-gates.ts is missing" }); continue; }
  process.stdout.write(`\n── ${step.id}: ${step.what}\n   ${command}\n`);
  const t0 = Date.now();
  // the checklist check is told which steps have passed so far (this script's own summary is written at the end)
  const extra = step.id === "checklist" ? [`--steps=${results.map((r) => `${r.id}:${r.status === "passed" ? "passed" : "failed"}`).join(",")}`] : [];
  const run = spawnSync(step.cmd[0], [...step.cmd.slice(1), ...extra], { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...step.env }, shell: process.platform === "win32" });
  const r: Result = { ...base, exit: run.status, seconds: Math.round((Date.now() - t0) / 1000), status: run.status === 0 ? "passed" : "failed" };
  if (step.counts) {
    try {
      Object.assign(r, step.counts());
      if (r.failed) r.status = "failed";
      if (r.skipped) { r.status = "failed"; r.note = `${r.skipped} test(s) were skipped; a skipped test is not a pass`; }
      if (!r.passed) { r.status = "failed"; r.note = "no tests ran"; }
    } catch {
      r.status = "failed";
      r.note = "the step left no readable result file";
    }
  }
  results.push(r);
  if (r.status === "failed" && step.id === "build") stop = true;
}

const notRun = results.filter((r) => r.status === "not run");
const failed = results.filter((r) => r.status === "failed");
const verdict = failed.length ? "FAILED" : notRun.length ? "INCOMPLETE" : "PASSED";
const out = {
  verdict, commit, uncommittedChanges: dirty, ranAt: new Date().toISOString(), node: process.version, platform: `${process.platform}-${process.arch}`,
  note: "Run on the development laptop. Nothing here was run on ARM64 or on Oracle Cloud.",
  steps: results,
};
const dir = path.join(ROOT, "docs", "evidence", "release");
mkdirSync(dir, { recursive: true });
if (!only) writeFileSync(path.join(dir, "verify.json"), JSON.stringify(out, null, 2) + "\n");

console.log(`\n══ Release verification: ${verdict} (commit ${commit}${dirty ? ", with uncommitted changes" : ""})`);
for (const r of results) {
  const counts = r.passed !== undefined ? ` ${r.passed} passed, ${r.failed} failed, ${r.skipped} skipped` : "";
  console.log(`  ${r.status === "passed" ? "PASS " : r.status === "failed" ? "FAIL " : "NOT RUN"} ${r.id.padEnd(9)}${counts}${r.note ? `  (${r.note})` : ""}`);
}
if (verdict === "INCOMPLETE") console.log("\nSome checks were not run. That is not a pass: run `npm run verify` with no flags.");
process.exit(verdict === "PASSED" ? 0 : 1);
