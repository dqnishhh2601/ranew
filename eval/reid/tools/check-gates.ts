// Recognition release check, run by `npm run verify` (step "reid") and `npm run reid:check`.
//
// It does NOT re-run the models (that needs the dataset, which is not in this repository). It re-reads the
// recorded final results and fails when the record and the app disagree:
//   1. the configuration was frozen before the final run, and the final run reports the frozen thresholds;
//   2. every rate in the record follows from its own counts, and every gate verdict follows from its rate;
//   3. the app ships exactly the tested settings (thresholds, references per cat, encoder);
//   4. the app's wording matches the verdict: if any gate was missed, Identify must be labelled experimental
//      and must not use the stronger "Closer match" label anywhere.
// Passing therefore means "the record is consistent and the app claims no more than was measured".
// It never means "the gates were met"; the verdict is printed and written to docs/evidence/reid/gate-check.json.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { IDENTIFY, REFERENCES_PER_CAT } from "../../../src/lib/identify";
import { MODELS } from "../../../worker/models";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));
const problems: string[] = [];
const check = (ok: boolean, what: string) => { if (!ok) problems.push(what); };
const near = (a: number, b: number) => Math.abs(a - b) < 0.0006;

interface Gate { gate: string; value: number; threshold: number; comparison: ">=" | "<="; result: "PASSED" | "MISSED" }
interface Config {
  overall: string; references_per_identity_cap: number; thresholds: typeof IDENTIFY;
  counts: Record<string, number>; rates: Record<string, number>; gates: Gate[];
}
const final = read("docs/evidence/reid/final-metrics.json") as { run_at: string; overall: string; frozen: { frozen_at: string }; primary: Config; secondary: Config };
const frozen = read("docs/evidence/reid/frozen.json") as {
  frozen_at: string; ranking: typeof IDENTIFY; gallery: { references_per_identity_cap: number };
  quality_gates: Record<string, number>;
  secondary: { ranking: typeof IDENTIFY; gallery: { references_per_identity_cap: number }; model: { repo: string; dtype: string; feature: string } };
};

// 1. frozen first, tested once, with the frozen numbers
check(Date.parse(frozen.frozen_at) < Date.parse(final.run_at), `the configuration was frozen (${frozen.frozen_at}) after the final run (${final.run_at})`);
check(final.frozen.frozen_at === frozen.frozen_at, "the final run names a different freeze than docs/evidence/reid/frozen.json");
const sameRule = (a: typeof IDENTIFY, b: typeof IDENTIFY) => a.floor === b.floor && a.strong === b.strong && a.margin === b.margin && a.maxCandidates === b.maxCandidates;
check(sameRule(final.primary.thresholds, frozen.ranking), "the primary result was not computed with the frozen thresholds");
check(sameRule(final.secondary.thresholds, frozen.secondary.ranking), "the secondary result was not computed with the frozen thresholds");
check(final.secondary.references_per_identity_cap === frozen.secondary.gallery.references_per_identity_cap, "the secondary result used a different reference cap than was frozen");

// 2. rates follow from counts, verdicts follow from rates
const REQUIRED: Record<string, [string, ">=" | "<="]> = {
  "known top-3 after abstention": ["known_top3_after_abstention_min", ">="],
  "unknown false-suggestion rate": ["unknown_false_suggestion_rate_max", "<="],
  "accepted top-1 precision": ["accepted_top1_precision_min", ">="],
  "known coverage (accepted)": ["known_coverage_min", ">="],
};
for (const [name, cfg] of [["primary", final.primary], ["secondary", final.secondary]] as const) {
  const c = cfg.counts, r = cfg.rates;
  check(near(r.known_top3_after_abstention, c.shown_top3 / c.known), `${name}: known top-3 after abstention does not equal shown_top3 / known`);
  check(near(r.unknown_false_suggestion_rate, c.unknown_any_suggestion / c.unknown), `${name}: unknown false-suggestion rate does not equal its counts`);
  check(c.accepted_known === 0 || near(r.accepted_top1_precision, c.accepted_known_correct / c.accepted_known), `${name}: accepted precision does not equal its counts`);
  check(near(r.known_coverage, c.accepted_known / c.known), `${name}: coverage does not equal its counts`);
  check(cfg.gates.length === 4, `${name}: expected four gates, found ${cfg.gates.length}`);
  const values: Record<string, number> = {
    "known top-3 after abstention": r.known_top3_after_abstention, "unknown false-suggestion rate": r.unknown_false_suggestion_rate,
    "accepted top-1 precision": r.accepted_top1_precision, "known coverage (accepted)": r.known_coverage,
  };
  for (const g of cfg.gates) {
    const req = REQUIRED[g.gate];
    if (!req) { problems.push(`${name}: unknown gate "${g.gate}"`); continue; }
    check(g.threshold === frozen.quality_gates[req[0]] && g.comparison === req[1], `${name}: gate "${g.gate}" was judged against a different requirement than was frozen`);
    check(near(g.value, values[g.gate]), `${name}: gate "${g.gate}" quotes a value that is not the measured rate`);
    const met = g.comparison === ">=" ? g.value >= g.threshold : g.value <= g.threshold;
    check((g.result === "PASSED") === met, `${name}: gate "${g.gate}" is marked ${g.result} but ${g.value} ${met ? "meets" : "does not meet"} ${g.comparison} ${g.threshold}`);
  }
  const allMet = cfg.gates.every((g) => g.result === "PASSED");
  check((cfg.overall === "validated") === allMet, `${name}: overall "${cfg.overall}" does not follow from its gates`);
}
const validated = final.primary.gates.every((g) => g.result === "PASSED");
check((final.overall === "validated") === validated, `overall verdict "${final.overall}" does not follow from the primary gates`);

// 3. the app ships what was tested (the "secondary" configuration: this encoder unchanged, three references per cat)
check(sameRule(IDENTIFY, final.secondary.thresholds), `src/lib/identify.ts ships ${JSON.stringify(IDENTIFY)}, but ${JSON.stringify(final.secondary.thresholds)} was tested`);
check(REFERENCES_PER_CAT === final.secondary.references_per_identity_cap, `the app compares ${REFERENCES_PER_CAT} references per cat, but ${final.secondary.references_per_identity_cap} was tested`);
const migrations = readdirSync(path.join(ROOT, "db", "migrations")).filter((f) => f.endsWith(".sql")).sort();
const lastMatch = migrations.filter((f) => readFileSync(path.join(ROOT, "db", "migrations", f), "utf8").includes("function api.match_refs")).pop();
const sql = lastMatch ? readFileSync(path.join(ROOT, "db", "migrations", lastMatch), "utf8") : "";
check(new RegExp(`r\\.k <= ${REFERENCES_PER_CAT}\\b`).test(sql), `the latest api.match_refs (${lastMatch ?? "none"}) does not apply the cap of ${REFERENCES_PER_CAT} references per cat`);
check(!process.env.EMBED_MODEL || process.env.EMBED_MODEL === frozen.secondary.model.repo, "EMBED_MODEL overrides the encoder that was tested");
check(MODELS.embed.id === frozen.secondary.model.repo && MODELS.embed.dtype === frozen.secondary.model.dtype, `the worker loads ${MODELS.embed.id} (${MODELS.embed.dtype}), but ${frozen.secondary.model.repo} (${frozen.secondary.model.dtype}) was tested`);
check(MODELS.embed.version.includes(".cls."), "the worker's encoder version is not the CLS feature that was tested");

// 4. the wording matches the verdict
const sources: string[] = [];
const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) sources.push(p); } };
walk(path.join(ROOT, "src"));
const text = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
if (!validated) {
  // Identify became Scan: the label is one constant (src/lib/scanCopy.ts) that the Scan page renders beside its heading.
  check(/SCAN_STATUS_LABEL = "Experimental"/.test(text("src/lib/scanCopy.ts")) && /data-testid="identify-experimental"[^>]*>\{SCAN_STATUS_LABEL\}</.test(text("src/app/(app)/scan/page.tsx")),
    "a gate was missed, but the Scan page does not carry the Experimental label");
  check(/experimental/i.test(text("src/server/features.ts")), "a gate was missed, but \"How Ranew helps\" does not call photo matching experimental");
  for (const p of sources) {
    const s = readFileSync(p, "utf8").split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/*")).join("\n");
    check(!/>\s*Closer match|"Closer match"/.test(s), `${path.relative(ROOT, p)} still shows a "Closer match" label, which the evaluation found wrong too often`);
    check(!/validated (retrieval|recognition|matching)|recognis\w+ (each|every|any) cat reliably/i.test(s), `${path.relative(ROOT, p)} describes recognition as validated or reliable`);
  }
}

const s = final.secondary;
const summary = {
  checked_at: new Date().toISOString(),
  verdict: validated ? "validated" : "experimental",
  what_this_check_means: "The record is consistent and the app ships the tested settings and claims no more than was measured. It does not mean the gates were met.",
  shipped: { thresholds: IDENTIFY, references_per_cat: REFERENCES_PER_CAT, encoder: MODELS.embed.version },
  shipped_configuration_on_the_final_set: {
    known_queries: s.counts.known, unknown_queries: s.counts.unknown,
    true_cat_offered_as_possible_match: `${s.counts.shown_top3} of ${s.counts.known}`,
    unknown_cat_offered_a_match: `${s.counts.unknown_any_suggestion} of ${s.counts.unknown}`,
    true_cat_among_nearest_three_without_any_threshold: `${s.counts.raw_top3} of ${s.counts.known}`,
    gates: s.gates.map((g) => ({ gate: g.gate, value: g.value, required: `${g.comparison} ${g.threshold}`, result: g.result })),
  },
  primary_gates: final.primary.gates.map((g) => ({ gate: g.gate, value: g.value, required: `${g.comparison} ${g.threshold}`, result: g.result })),
  problems,
};
writeFileSync(path.join(ROOT, "docs", "evidence", "reid", "gate-check.json"), JSON.stringify(summary, null, 2) + "\n");

console.log(`Recognition verdict on the final set: ${summary.verdict.toUpperCase()}`);
for (const g of s.gates) console.log(`  ${g.result.padEnd(6)} ${g.gate}: ${(g.value * 100).toFixed(1)}% (required ${g.comparison} ${(g.threshold * 100).toFixed(0)}%)   [shipped configuration]`);
console.log(`  shipped: floor ${IDENTIFY.floor}, ${REFERENCES_PER_CAT} references per cat, ${MODELS.embed.version}`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + problems.map((p) => `  - ${p}`).join("\n"));
  process.exit(1);
}
console.log(validated ? "Record consistent; the app ships the tested settings." : "Record consistent; the app ships the tested settings and labels Identify experimental, as a missed gate requires.");
