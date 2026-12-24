// Keeps docs/release-checklist.md honest. A row may say "Passed" only if the tests it names really ran and passed
// in the last verification run, and every evidence file it points at exists.
//
//   npx tsx scripts/check-checklist.ts            (run by `npm run verify` after the browser tests)
//
// How a row names its checks (in the "Check" column):
//   e2e:"part of a browser test title"   every browser test whose title contains it must have passed, in every engine that ran it
//   db:"part of a database test title"   same, from the database suite
//   unit:"part of a unit test title"     same, from the unit suite
//   verify:"step"                        that step of `npm run verify` passed (types, lint, photos, map, reid, build, bundle…)
//   manual:"what was looked at"          a person's check; never enough for "Passed" without an evidence file
// Statuses: Passed, Failed, Blocked, Unverified, Experimental. Anything else is an error.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/env";

const STATUSES = ["Passed", "Failed", "Blocked", "Unverified", "Experimental"] as const;
const file = path.join(ROOT, "docs", "release-checklist.md");
const tmp = path.join(ROOT, ".data", "verify");

type Outcome = "passed" | "failed";
interface Titles { [title: string]: Outcome }

function vitest(name: string): Titles | null {
  const p = path.join(tmp, name);
  if (!existsSync(p)) return null;
  const r = JSON.parse(readFileSync(p, "utf8")) as { testResults: { assertionResults: { fullName: string; status: string }[] }[] };
  const out: Titles = {};
  for (const f of r.testResults) for (const t of f.assertionResults) out[t.fullName] = t.status === "passed" && out[t.fullName] !== "failed" ? "passed" : "failed";
  return out;
}

interface PwSuite { specs?: { title: string; tests: { projectName: string; status: string }[] }[]; suites?: PwSuite[] }
function playwright(): Titles | null {
  const p = path.join(ROOT, ".data", "e2e-results.json");
  if (!existsSync(p)) return null;
  const out: Titles = {};
  const walk = (s: PwSuite) => {
    for (const spec of s.specs ?? []) {
      // "expected" is Playwright's word for a test that passed in that engine; skipped or flaky is not a pass
      const ok = spec.tests.length > 0 && spec.tests.every((t) => t.status === "expected");
      out[spec.title] = ok && out[spec.title] !== "failed" ? "passed" : "failed";
    }
    for (const c of s.suites ?? []) walk(c);
  };
  for (const s of (JSON.parse(readFileSync(p, "utf8")) as { suites: PwSuite[] }).suites) walk(s);
  return out;
}

function verifySteps(): Titles | null {
  const p = path.join(ROOT, "docs", "evidence", "release", "verify.json");
  if (!existsSync(p)) return null;
  const out: Titles = {};
  for (const s of (JSON.parse(readFileSync(p, "utf8")) as { steps: { id: string; status: string }[] }).steps) out[s.id] = s.status === "passed" ? "passed" : "failed";
  return out;
}

const sources: Record<string, { what: string; titles: Titles | null; exact?: boolean }> = {
  e2e: { what: "browser tests (.data/e2e-results.json)", titles: playwright() },
  db: { what: "database tests (.data/verify/db.json)", titles: vitest("db.json") },
  unit: { what: "unit tests (.data/verify/unit.json)", titles: vitest("unit.json") },
  verify: { what: "verification steps (docs/evidence/release/verify.json)", titles: verifySteps(), exact: true },
};
// `npm run verify` calls this before it has written its own summary; it passes the steps that have passed so far.
const stepsSoFar = process.argv.find((a) => a.startsWith("--steps="))?.slice(8);
if (stepsSoFar !== undefined) sources.verify.titles = Object.fromEntries(stepsSoFar.split(",").filter(Boolean).map((s) => { const [id, st] = s.split(":"); return [id, st === "passed" ? "passed" : "failed"] as const; }));

if (!existsSync(file)) { console.error("docs/release-checklist.md is missing"); process.exit(1); }
const rows = readFileSync(file, "utf8").split("\n").filter((l) => /^\| R-[A-Z]+\d+ /.test(l));
const problems: string[] = [];
const count: Record<string, number> = {};
const manualOnly: string[] = [];
const ids = new Set<string>();

for (const line of rows) {
  const cells = line.split("|").slice(1, -1).map((c) => c.trim());
  const id = cells[0];
  if (ids.has(id)) problems.push(`${id}: the id is used twice`);
  ids.add(id);
  const status = cells[cells.length - 1].replace(/\*/g, "").split(/[\s(]/)[0];
  if (!(STATUSES as readonly string[]).includes(status)) { problems.push(`${id}: status "${cells[cells.length - 1]}" is not one of ${STATUSES.join(", ")}`); continue; }
  count[status] = (count[status] ?? 0) + 1;

  for (const m of line.matchAll(/`((?:docs|eval|e2e|tests|scripts|deploy|src|db|assets|public|worker)\/[^`*?]+)`/g)) {
    // `npm run verify` writes its own summary after this check, so on a first run that one file is not there yet
    if (stepsSoFar !== undefined && m[1] === "docs/evidence/release/verify.json") continue;
    if (!existsSync(path.join(ROOT, m[1]))) problems.push(`${id}: points at ${m[1]}, which does not exist`);
  }

  const refs = [...line.matchAll(/(e2e|db|unit|verify|manual):"([^"]+)"/g)].map((m) => ({ kind: m[1], text: m[2] }));
  const automated = refs.filter((r) => r.kind !== "manual");
  if (status !== "Passed") continue;
  if (!refs.length) { problems.push(`${id}: marked Passed without naming any check`); continue; }
  if (!automated.length) {
    manualOnly.push(id);
    if (!/`(docs|eval|deploy|assets|public)\//.test(line)) problems.push(`${id}: Passed on a manual check alone needs an evidence file`);
  }
  for (const r of automated) {
    const src = sources[r.kind];
    if (!src.titles) { problems.push(`${id}: ${r.kind}:"${r.text}" cannot be checked, the ${src.what} have not been produced`); continue; }
    const found = Object.entries(src.titles).filter(([title]) => (src.exact ? title === r.text : title.includes(r.text)));
    if (!found.length) problems.push(`${id}: no test matches ${r.kind}:"${r.text}"`);
    for (const [title, outcome] of found) if (outcome !== "passed") problems.push(`${id}: ${r.kind} "${title.slice(0, 90)}" did not pass`);
  }
}

console.log(`Release checklist: ${rows.length} requirements. ${STATUSES.map((s) => `${count[s] ?? 0} ${s}`).join(" · ")}`);
if (manualOnly.length) console.log(`Passed on a person's check plus evidence, not machine-checked here: ${manualOnly.join(", ")}`);
if (rows.length < 40) problems.push("fewer than 40 requirement rows were found; the table may be malformed");
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + problems.map((p) => `  - ${p}`).join("\n"));
  process.exit(1);
}
console.log("Every row marked Passed names checks that ran and passed, and every evidence file exists.");
