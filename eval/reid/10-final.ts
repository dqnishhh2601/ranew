// Step 10 — the final evaluation, run ONCE with the frozen configuration(s).
//   npx tsx eval/reid/10-final.ts            (refuses when docs/evidence/reid/final-metrics.json already exists)
//   npx tsx eval/reid/10-final.ts --render   (rebuilds report.md from the stored metrics; computes nothing)
//   npx tsx eval/reid/10-final.ts --rehearsal  (same code on the DEVELOPMENT partition, written to .data/reid/work/rehearsal;
//                                               a test of this script, not evidence: its thresholds were chosen on that data)
// Needs: frozen.json, then 05-prepare.ts --partition final and 06-embed.ts --partition final.
// Output: docs/evidence/reid/final-metrics.json and docs/evidence/reid/report.md
import { writeFileSync } from "node:fs";
import path from "node:path";
import { IDENTIFY } from "../../src/lib/identify";
import { DATASET, EVIDENCE, WORK, has, readJson, round, writeJson } from "./lib/common";
import { assertFrozenFor, frozenTransform, variantOf, type Frozen, type FrozenConfig } from "./lib/frozen";
import { manifestPath, type Manifest, type Partition } from "./lib/manifest";
import { bootstrap, count, decide, denominators, gallery, rankQueries, rates, variantName, vectors, type Counts, type Rates } from "./lib/metrics";
import { gateTable, rounded } from "./lib/protocol";

const OUT = path.join(EVIDENCE, "final-metrics.json");
const render = process.argv.includes("--render");
const rehearsal = process.argv.includes("--rehearsal");
const PARTITION: Partition = rehearsal ? "dev" : "final";

interface PerCat { identity: string; references_admitted: number; reference_sessions: number; queries: number; raw_top1: number; raw_top3: number; shown_top3: number; nothing_shown: number; accepted: number; accepted_correct: number }
interface WrongTop1 { query: string; true_cat: string; top1: string; top1_score: number; top1_best_reference: string; true_cat_rank: number | string; true_cat_score: number | null; shown_to_user: string[]; accepted_as_closer_match: boolean }
interface UnknownShown { query: string; suggested: { cat: string; score: number }[]; best_reference: string; accepted_as_closer_match: boolean }
interface Block {
  label: string; variant: string; overall: "validated retrieval" | "experimental";
  references_per_identity_cap: number; references_admitted_under_cap: number; thresholds: { floor: number; strong: number; margin: number; maxCandidates: number };
  counts: Counts; rates: Record<keyof Rates, number | null>; ci95: Record<keyof Rates, [number, number] | null>; gates: ReturnType<typeof gateTable>;
  per_cat: PerCat[];
  confusions: { known_wrong_top1: WrongTop1[]; known_true_cat_not_shown: { query: string; true_cat: string; top1_score: number }[]; unknown_shown_a_suggestion: UnknownShown[] };
  exploratory_other_caps_same_thresholds: (Record<keyof Rates, number | null> & { cap: number })[];
}
interface Final {
  run_at: string; status: string; overall: Block["overall"]; dataset: string; frozen: Frozen;
  denominators: ReturnType<typeof denominators>; random_baseline: { top1: number; top3: number }; bootstrap: string;
  colour_histogram_baseline: { raw_top1: number; raw_top3: number; view: string; cap: number };
  detector: { role: string; photographs: number; no_cat_found_whole_frame_used: number; more_than_one_cat_most_confident_box_used: number; person_detected: number }[];
  primary: Block; secondary: Block | null;
  exploratory: Record<string, unknown>;
  latency: { machine: Record<string, unknown>; note: string; linux_arm64: unknown; results: Record<string, unknown>[] } | null;
}

function evaluate(m: Manifest, c: FrozenConfig, label: string): Block {
  const v = variantOf(c);
  const vec = vectors(PARTITION, v, frozenTransform(c));
  const cap = c.gallery.references_per_identity_cap;
  const cfg = { floor: c.ranking.floor, strong: c.ranking.strong, margin: c.ranking.margin, maxCandidates: c.ranking.maxCandidates };
  const refs = gallery(m, cap);
  const results = rankQueries(m, vec, cap, refs);
  const counts = count(results, cfg);
  const r = rates(counts);
  const gates = gateTable(r);
  const s3 = (x: number) => round(x, 3);
  const perCat: PerCat[] = m.identities.filter((i) => i.kind === "enrolled").map((i) => {
    const mine = results.filter((x) => x.known && x.identity === i.id);
    const d = mine.map((x) => decide(x, cfg));
    const myRefs = refs.filter((x) => x.identity === i.id);
    return {
      identity: i.id, references_admitted: myRefs.length, reference_sessions: new Set(myRefs.map((x) => x.session)).size, queries: mine.length,
      raw_top1: mine.filter((x) => x.ranked[0]?.identity === i.id).length, raw_top3: mine.filter((x) => x.ranked.slice(0, 3).some((y) => y.identity === i.id)).length,
      shown_top3: d.filter((x) => x.shown.some((y) => y.identity === i.id)).length, nothing_shown: d.filter((x) => !x.shown.length).length,
      accepted: d.filter((x) => x.accepted).length, accepted_correct: d.filter((x, k) => x.accepted && x.shown[0].identity === mine[k].identity).length,
    };
  });
  const wrong: WrongTop1[] = results.filter((x) => x.known && x.ranked[0]?.identity !== x.identity).map((x) => {
    const d = decide(x, cfg);
    const rank = x.ranked.findIndex((y) => y.identity === x.identity);
    return { query: x.key, true_cat: x.identity, top1: x.ranked[0].identity, top1_score: s3(x.ranked[0].score), top1_best_reference: x.ranked[0].photo, true_cat_rank: rank < 0 ? "below 5" : rank + 1, true_cat_score: rank < 0 ? null : s3(x.ranked[rank].score), shown_to_user: d.shown.map((y) => y.identity), accepted_as_closer_match: d.accepted };
  });
  const notShown = results.filter((x) => x.known && x.ranked[0]?.identity === x.identity && !decide(x, cfg).shown.length).map((x) => ({ query: x.key, true_cat: x.identity, top1_score: s3(x.ranked[0].score) }));
  const unknownShown: UnknownShown[] = results.filter((x) => !x.known && decide(x, cfg).shown.length).map((x) => {
    const d = decide(x, cfg);
    return { query: x.key, suggested: d.shown.map((y) => ({ cat: y.identity, score: s3(y.score) })), best_reference: x.ranked[0].photo, accepted_as_closer_match: d.accepted };
  });
  return {
    label, variant: variantName(v), overall: gates.every((g) => g.result === "PASSED") ? "validated retrieval" : "experimental",
    references_per_identity_cap: cap, references_admitted_under_cap: refs.length, thresholds: cfg,
    counts, rates: rounded(r), ci95: bootstrap(results, cfg), gates, per_cat: perCat,
    confusions: { known_wrong_top1: wrong, known_true_cat_not_shown: notShown, unknown_shown_a_suggestion: unknownShown },
    exploratory_other_caps_same_thresholds: [1, 2, 3, 5, 8].map((k) => ({ cap: k, ...rounded(rates(count(rankQueries(m, vec, k), cfg))) })),
  };
}

function compute(): Final {
  const frozen = assertFrozenFor(manifestPath("final"));
  const m = readJson<Manifest>(manifestPath(PARTITION));
  const D = denominators(m);
  const primary = evaluate(m, frozen, "primary (decides the gate verdict)");
  const secondary = frozen.secondary ? evaluate(m, frozen.secondary, `secondary — ${frozen.secondary.label}`) : null;

  const histCap = frozen.gallery.references_per_identity_cap;
  const hist = rates(count(rankQueries(m, vectors(PARTITION, { encoder: "hist", view: frozen.preprocessing.view, feature: "hist" }), histCap), primary.thresholds));
  const prepIndex = readJson<Record<string, { cats: number; people: number }>>(path.join(WORK, "prep", PARTITION, "index.json"));
  const roleOf = new Map(m.items.map((i) => [i.key, i.role]));
  const detector = (["reference", "query", "unknown_query"] as const).map((role) => {
    const keys = Object.keys(prepIndex).filter((k) => roleOf.get(k) === role);
    return { role, photographs: keys.length, no_cat_found_whole_frame_used: keys.filter((k) => prepIndex[k].cats === 0).length, more_than_one_cat_most_confident_box_used: keys.filter((k) => prepIndex[k].cats > 1).length, person_detected: keys.filter((k) => prepIndex[k].people > 0).length };
  });

  // Exploratory, NOT part of any frozen result and not used for any gate.
  const exploratory: Record<string, unknown> = { note: "Computed in the same run from the same cached vectors. None of this was frozen; it is context, not the reported result." };
  const shippedEncoder = [frozen, frozen.secondary].find((c) => c && c.model.encoder === "dinov2-small.fp32" && c.preprocessing.view === "crop");
  if (shippedEncoder) {
    const asShipped = rankQueries(m, vectors(PARTITION, { encoder: "dinov2-small.fp32", view: "crop", feature: "cls" }), 8);
    const r = rates(count(asShipped, IDENTIFY));
    exploratory.app_as_shipped_before_this_evaluation = { model: "Xenova/dinov2-small fp32, CLS, cropped, every reference admitted (pool of up to 8)", thresholds: IDENTIFY, counts: count(asShipped, IDENTIFY), rates: rounded(r), gates: gateTable(r) };
  }

  const latPath = path.join(WORK, "latency.json");
  const lat = has(latPath) ? readJson<{ machine: Record<string, unknown>; note: string; linux_arm64: unknown; results: Record<string, unknown>[] }>(latPath) : null;
  return {
    run_at: new Date().toISOString(),
    status: rehearsal ? "REHEARSAL on the development partition. Not evidence." : "Final partition, frozen configuration, single run.",
    overall: primary.overall,
    dataset: `${DATASET.attribution} — ${DATASET.page}`,
    frozen, denominators: D,
    random_baseline: { top1: round(1 / D.gallery_identities, 4), top3: round(3 / D.gallery_identities, 4) },
    bootstrap: "percentile bootstrap, 2000 resamples of IDENTITIES with all of their queries (known and unknown identities resampled separately); the gallery is held fixed",
    colour_histogram_baseline: { raw_top1: round(hist.raw_top1, 4), raw_top3: round(hist.raw_top3, 4), view: frozen.preprocessing.view, cap: histCap },
    detector, primary, secondary, exploratory,
    latency: lat ? { machine: lat.machine, note: lat.note, linux_arm64: lat.linux_arm64, results: lat.results.filter((x) => x.encoder === frozen.model.encoder) } : null,
  };
}

function report(f: Final): string {
  const p = (x: number | null | undefined) => (x === null || x === undefined ? "n/a" : `${(x * 100).toFixed(1)}%`);
  const D = f.denominators, z = f.frozen;
  const L: string[] = [];
  const describe = (c: FrozenConfig, b: Block) => {
    L.push(`- Model: \`${c.model.repo}\` (${c.model.dtype}). Feature: ${c.model.pooling}. Post-processing: ${c.model.post_processing.description}.`);
    L.push(`- Input: ${c.preprocessing.view === "crop" ? "cat crop from the app's detector (whole frame when no cat is found)" : "whole frame"}.`);
    L.push(`- Gallery: at most ${b.references_per_identity_cap} reference photographs per cat (${b.references_admitted_under_cap} admitted of a pool of ${D.reference_pool_photographs}).`);
    L.push(`- Ranking rule (\`src/lib/identify.ts\`): floor ${b.thresholds.floor}; closer-match band at ${b.thresholds.strong} with a lead of ${b.thresholds.margin}; at most ${b.thresholds.maxCandidates} suggestions.`);
  };
  const gatesTable = (b: Block) => {
    L.push("| Gate | Result | Value | Required |", "|---|---|---|---|");
    for (const g of b.gates) L.push(`| ${g.gate} | **${g.result}** | ${p(g.value)} | ${g.comparison === ">=" ? "at least" : "at most"} ${p(g.threshold)} |`);
  };
  const resultsTable = (b: Block) => {
    const c = b.counts;
    const ci = (k: keyof Rates) => { const x = b.ci95[k]; return x ? `${p(x[0])} – ${p(x[1])}` : "n/a"; };
    const row = (name: string, k: keyof Rates, frac: string) => `| ${name} | ${p(b.rates[k])} | ${frac} | ${ci(k)} |`;
    L.push("| Measure | Value | Count | 95% interval (bootstrap by identity) |", "|---|---|---|---|");
    L.push(row("Raw top-1 (no threshold)", "raw_top1", `${c.raw_top1} / ${c.known}`));
    L.push(row("Raw top-3 (no threshold)", "raw_top3", `${c.raw_top3} / ${c.known}`));
    L.push(row("Known top-3 after abstention (nothing shown = miss)", "known_top3_after_abstention", `${c.shown_top3} / ${c.known}`));
    L.push(row("Known top-1 after abstention", "known_top1_after_abstention", `${c.shown_top1} / ${c.known}`));
    L.push(row("Unknown false-suggestion rate", "unknown_false_suggestion_rate", `${c.unknown_any_suggestion} / ${c.unknown}`));
    L.push(row("Accepted (closer-match) top-1 precision, known queries", "accepted_top1_precision", `${c.accepted_known_correct} / ${c.accepted_known}`));
    L.push(row("Known coverage (accepted / all known)", "known_coverage", `${c.accepted_known} / ${c.known}`));
    L.push(row("Accepted precision counting accepted unknowns as errors", "accepted_precision_open_set", `${c.accepted_known_correct} / ${c.accepted_known + c.accepted_unknown}`));
    L.push(row("Unknown queries accepted as a closer match", "unknown_accepted_rate", `${c.accepted_unknown} / ${c.unknown}`));
    L.push("", `Of the ${c.known} known queries: true cat shown for ${c.shown_top3}, only wrong cats shown for ${c.known_wrong_only}, nothing shown for ${c.known_nothing_shown}.`, "");
  };
  const perCat = (b: Block) => {
    L.push("| Cat | References admitted (sessions) | Queries | Raw top-1 | Raw top-3 | Shown true cat | Shown nothing | Accepted | Accepted and correct |", "|---|---|---|---|---|---|---|---|---|");
    for (const x of b.per_cat) L.push(`| ${x.identity} | ${x.references_admitted} (${x.reference_sessions}) | ${x.queries} | ${x.raw_top1} | ${x.raw_top3} | ${x.shown_top3} | ${x.nothing_shown} | ${x.accepted} | ${x.accepted_correct} |`);
    L.push("");
  };
  const confusions = (b: Block) => {
    const kw = b.confusions.known_wrong_top1;
    L.push(`**Known cat, wrong first rank (${kw.length})**`, "", "| Query | True cat | Ranked first | Score | True cat's rank (score) | Suggestions shown | Shown as closer match |", "|---|---|---|---|---|---|---|");
    for (const x of kw) L.push(`| ${x.query} | ${x.true_cat} | ${x.top1} | ${x.top1_score} | ${x.true_cat_rank}${x.true_cat_score === null ? "" : ` (${x.true_cat_score})`} | ${x.shown_to_user.join(", ") || "none"} | ${x.accepted_as_closer_match ? "yes" : "no"} |`);
    const us = b.confusions.unknown_shown_a_suggestion;
    L.push("", `**Unknown cat shown a suggestion (${us.length})**`, "", "| Query | Suggested (score) | Shown as closer match |", "|---|---|---|");
    for (const x of us) L.push(`| ${x.query} | ${x.suggested.map((s) => `${s.cat} (${s.score})`).join(", ")} | ${x.accepted_as_closer_match ? "yes" : "no"} |`);
    const ns = b.confusions.known_true_cat_not_shown;
    L.push("", `**Known cat ranked first but below the floor, so nothing was suggested (${ns.length})**`, "", ns.length ? ns.map((x) => `${x.query} (${x.top1_score})`).join(", ") : "None.", "");
  };

  L.push("# Individual cat re-identification — final evaluation", "");
  L.push(`**Overall: ${f.overall.toUpperCase()}.** ${f.overall === "validated retrieval" ? "Every frozen quality gate was met on the final partition." : "At least one frozen quality gate was missed on the final partition, so the feature must be described as experimental."}`, "");
  L.push(`Run at ${f.run_at}. Configuration frozen at ${z.frozen_at}, before the final partition was prepared, embedded or scored. Generated by \`eval/reid/10-final.ts\`; machine-readable copy: \`final-metrics.json\`.`, "");
  L.push("## What was tested", "");
  L.push(`- Dataset: ${f.dataset} (see \`dataset-and-licence.md\`).`);
  L.push(`- Gallery: ${D.gallery_identities} identities: ${D.enrolled_identities} enrolled cats plus ${D.distractor_identities} distractors that have references but no query.`);
  L.push(`- Known queries: ${D.known_queries} photographs of the ${D.enrolled_identities} enrolled cats (${D.enrolled_identities_with_2_or_more_queries} cats have 2 or more), each from a capture session that contributes no reference.`);
  L.push(`- Unknown queries: ${D.unknown_queries} photographs of ${D.unknown_identities} cats that have no photograph in the gallery.`);
  L.push(`- Random baseline with ${D.gallery_identities} gallery identities: top-1 ${p(f.random_baseline.top1)}, top-3 ${p(f.random_baseline.top3)}. Colour-histogram baseline (same input, same gallery): top-1 ${p(f.colour_histogram_baseline.raw_top1)}, top-3 ${p(f.colour_histogram_baseline.raw_top3)}.`, "");
  L.push("### Primary configuration (decides the verdict)", "");
  describe(z, f.primary);
  L.push("", "## Quality gates — primary configuration", "");
  gatesTable(f.primary);
  L.push("", "Gates are judged on the point estimates. The intervals below are wide because the test has few identities; a gate passed or missed by a few points could go the other way on another sample.", "");
  L.push("## Results — primary configuration", "");
  resultsTable(f.primary);
  L.push(`Intervals: ${f.bootstrap}.`, "");
  L.push("### Per-cat results (enrolled cats)", "");
  perCat(f.primary);
  L.push("### Confusion examples", "", "Photographs are named by their dataset-relative file name; no photograph is copied into this repository.", "");
  confusions(f.primary);
  if (f.secondary && z.secondary) {
    L.push(`## Secondary configuration — ${z.secondary.label}`, "", z.secondary.why, "");
    describe(z.secondary, f.secondary);
    L.push("", `Verdict for this configuration on its own: **${f.secondary.overall.toUpperCase()}**.`, "");
    gatesTable(f.secondary);
    L.push("");
    resultsTable(f.secondary);
    L.push("### Per-cat results", "");
    perCat(f.secondary);
    L.push("### Confusion examples", "");
    confusions(f.secondary);
  }
  L.push("## Detector outcome on the final photographs", "", "| Role | Photographs | No cat found (whole frame used) | More than one cat (most confident box used) | Person flagged |", "|---|---|---|---|---|");
  for (const d of f.detector) L.push(`| ${d.role} | ${d.photographs} | ${d.no_cat_found_whole_frame_used} | ${d.more_than_one_cat_most_confident_box_used} | ${d.person_detected} |`);
  L.push("", "In the app, a photograph with no detected cat is only compared when the person insists there is a cat, and a photograph with several cats asks the person to pick one. The evaluation always compares: whole frame in the first case, most confident box in the second. No photograph was removed for either reason.", "");
  L.push("## Time and memory (primary model)", "");
  const lat = f.latency?.results ?? [];
  if (lat.length) {
    L.push("| Mode | Model load | First result after process start (cold) | Warm median | Warm p90 | Peak RSS |", "|---|---|---|---|---|---|");
    for (const x of lat) L.push(`| ${x.mode === "pipeline" ? "Whole request path: sanitise + detector + crop + encoder" : "Encoder only, on a prepared crop"} | ${x.model_load_ms} ms | ${x.cold_process_start_to_first_result_ms} ms | ${x.warm_median_ms} ms | ${x.warm_p90_ms} ms | ${x.peak_rss_mb} MB |`);
    L.push("", `${f.latency!.note} Measured on development photographs, x64 CPU, no GPU. Nothing was run on ARM64: see \`model-comparison.md\`.`, "");
  } else L.push("No latency file was found; run `07-latency.ts`.", "");
  L.push("## Exploratory (not frozen, not used for any gate)", "", "Computed in the same run from the same cached vectors, as context only.", "");
  L.push("Primary configuration with other reference caps, same thresholds:", "", "| Cap | Raw top-1 | Raw top-3 | Known top-3 after abstention | Unknown false suggestions | Accepted precision | Coverage |", "|---|---|---|---|---|---|---|");
  for (const x of f.primary.exploratory_other_caps_same_thresholds) L.push(`| ${x.cap}${x.cap === f.primary.references_per_identity_cap ? " (frozen)" : ""} | ${p(x.raw_top1)} | ${p(x.raw_top3)} | ${p(x.known_top3_after_abstention)} | ${p(x.unknown_false_suggestion_rate)} | ${p(x.accepted_top1_precision)} | ${p(x.known_coverage)} |`);
  const shipped = f.exploratory.app_as_shipped_before_this_evaluation as { thresholds: typeof IDENTIFY; rates: Record<keyof Rates, number | null>; counts: Counts } | undefined;
  if (shipped) L.push("", `The app as it was before this evaluation (DINOv2-small CLS on the crop, every reference admitted, thresholds ${shipped.thresholds.floor} / ${shipped.thresholds.strong} / ${shipped.thresholds.margin}) on the same final queries: raw top-1 ${p(shipped.rates.raw_top1)}, raw top-3 ${p(shipped.rates.raw_top3)}, known top-3 after abstention ${p(shipped.rates.known_top3_after_abstention)} (${shipped.counts.shown_top3} / ${shipped.counts.known}), unknown false-suggestion rate ${p(shipped.rates.unknown_false_suggestion_rate)} (${shipped.counts.unknown_any_suggestion} / ${shipped.counts.unknown}), accepted precision ${p(shipped.rates.accepted_top1_precision)}, coverage ${p(shipped.rates.known_coverage)}.`);
  L.push("", "See `limitations.md` for what these numbers do and do not say about community cats in Yishun.", "");
  return L.join("\n");
}

if (rehearsal) {
  const f = compute();
  const dir = path.join(WORK, "rehearsal");
  writeJson(path.join(dir, "metrics.json"), f);
  writeFileSync(path.join(dir, "report.md"), report(f));
  console.log(`[rehearsal] development partition, not evidence: ${f.primary.variant} → ${JSON.stringify(f.primary.rates)}`);
  if (f.secondary) console.log(`[rehearsal] secondary ${f.secondary.variant} → ${JSON.stringify(f.secondary.rates)}`);
} else if (render) {
  if (!has(OUT)) throw new Error("no final-metrics.json to render");
  writeFileSync(path.join(EVIDENCE, "report.md"), report(readJson<Final>(OUT)));
  console.log("[final] report.md rebuilt from the stored metrics; nothing was recomputed");
} else {
  if (has(OUT)) throw new Error("docs/evidence/reid/final-metrics.json already exists: the final evaluation has been run. Use --render to rebuild the report from it.");
  const f = compute();
  writeJson(OUT, f);
  writeFileSync(path.join(EVIDENCE, "report.md"), report(f));
  for (const b of [f.primary, f.secondary]) {
    if (!b) continue;
    console.log(`[final] ${b.label}: ${b.variant} → ${b.overall.toUpperCase()}`);
    for (const g of b.gates) console.log(`[final]   ${g.result.padEnd(6)} ${g.gate}: ${g.value} (${g.comparison} ${g.threshold})`);
    console.log(`[final]   ${JSON.stringify(b.rates)}`);
  }
}
