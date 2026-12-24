// The pre-declared protocol of the model comparison and of the freeze: how operating points are chosen on
// development data and how one variant is selected. Written before any model was run on any evaluation photograph.
import type { IdentifyConfig } from "../../../src/lib/identify";
import { rng, round, shuffled } from "./common";
import { GRID, bestAcceptRule, count, floorForUnknownRate, rates, type Counts, type QueryResult, type Rates } from "./metrics";

export const PROTOCOL = {
  comparison_cap: 5,
  caps: [1, 2, 3, 5, 8],
  floor_rule: "smallest floor on the 0.005 grid at which at most 5% of development unknown queries are shown any suggestion (half the 10% gate, as headroom)",
  floor_target_unknown_rate: 0.05,
  accept_rule: "the (strong, margin) pair with the largest known coverage whose open-set accepted precision is at least 95% on development data (unknown queries that are accepted count as errors); ties go to the stricter pair",
  accept_min_open_set_precision: 0.95,
  primary_metric: "cross-validated known top-3 after abstention (development partition)",
  selection_rule: "highest primary metric among variants whose encoder licence is permissive and which run under onnxruntime-node; a variant within 2 percentage points of the best is preferred when it is the model the app already ships (no migration) or, failing that, when its model file is smaller",
  post_processing_rule: "a fixed post-processing of the vector is a freeze candidate only if its thresholds transfer: in the cross-fitted check, a floor chosen while the transform was fitted on the tested gallery must let through an unknown rate within 3 percentage points of the 5% target once the transform has not seen the gallery",
  transfer_tolerance: 0.03,
  cap_rule: "for the selected variant, the smallest cap in {1,2,3,5,8} whose cross-validated primary metric is within 1 percentage point of the best cap",
  cross_validation: "5 folds over identities (known and unknown identities folded separately, seed 20261224); thresholds are chosen on 4 folds and applied to the 5th; the gallery is always the full development gallery",
} as const;

export const cfgOf = (floor: number, strong: number, margin: number): IdentifyConfig => ({ floor, strong, margin, maxCandidates: 3 });
const r4 = (x: number | null) => (x === null ? null : round(x, 4));
export const rounded = (r: Rates) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, r4(v as number | null)])) as Record<keyof Rates, number | null>;

/** Area under the ROC curve: does a correctly ranked known query score higher than an unknown query? (threshold-free) */
export function auroc(results: QueryResult[]): number {
  const pos = results.filter((r) => r.known && r.ranked[0]?.identity === r.identity).map((r) => r.ranked[0].score);
  const neg = results.filter((r) => !r.known).map((r) => r.ranked[0]?.score ?? -1);
  if (!pos.length || !neg.length) return 0;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

/** Operating point by the protocol's floor rule and accept rule. */
export function choose(results: QueryResult[]): IdentifyConfig & { accept_rule_found: boolean } {
  const floor = floorForUnknownRate(results, PROTOCOL.floor_target_unknown_rate);
  const a = bestAcceptRule(results, floor, PROTOCOL.accept_min_open_set_precision);
  // no pair reaches the precision target: fall back to the strictest band on the grid (accept nothing rather than accept wrongly)
  return { ...cfgOf(floor, a?.strong ?? GRID[GRID.length - 1], a?.margin ?? 0.1), accept_rule_found: !!a };
}

function folds(results: QueryResult[], k = 5): QueryResult[][] {
  const out: QueryResult[][] = Array.from({ length: k }, () => []);
  for (const known of [true, false]) {
    const ids = shuffled([...new Set(results.filter((r) => r.known === known).map((r) => r.identity))].sort(), rng(20261224 + (known ? 1 : 2)));
    ids.forEach((id, i) => out[i % k].push(...results.filter((r) => r.known === known && r.identity === id)));
  }
  return out;
}

export function crossValidated(results: QueryResult[]) {
  const f = folds(results);
  const total: Counts = { known: 0, unknown: 0, raw_top1: 0, raw_top3: 0, shown_top1: 0, shown_top3: 0, known_nothing_shown: 0, known_wrong_only: 0, accepted_known: 0, accepted_known_correct: 0, unknown_any_suggestion: 0, accepted_unknown: 0 };
  const chosen: IdentifyConfig[] = [];
  f.forEach((test, i) => {
    const cfg = choose(f.filter((_, j) => j !== i).flat());
    chosen.push(cfgOf(cfg.floor, cfg.strong, cfg.margin));
    const c = count(test, cfg);
    for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += c[key];
  });
  return { counts: total, rates: rounded(rates(total)), thresholds_per_fold: chosen };
}

export const GATES = {
  known_top3_after_abstention_min: 0.8,
  unknown_false_suggestion_rate_max: 0.1,
  accepted_top1_precision_min: 0.9,
  known_coverage_min: 0.6,
  definitions: {
    known_top3_after_abstention: "known queries whose true cat is among the suggestions shown (score at or above the floor, at most three), divided by ALL known queries; a query shown nothing counts as a miss",
    unknown_false_suggestion_rate: "unknown queries (cats with no reference in the gallery) shown at least one suggestion, divided by all unknown queries",
    accepted_top1_precision: "among known queries whose first suggestion is in the 'closer match' band (score at or above strong, and clear of the second shown suggestion by at least margin), the share whose first suggestion is the true cat",
    known_coverage: "known queries whose first suggestion is in the 'closer match' band, divided by all known queries",
  },
} as const;

export function gateTable(r: Rates) {
  const row = (name: string, value: number | null, threshold: number, atLeast: boolean) => ({ gate: name, value: r4(value), threshold, comparison: atLeast ? ">=" : "<=", result: value === null ? "MISSED" : (atLeast ? value >= threshold : value <= threshold) ? "PASSED" : "MISSED" });
  return [
    row("known top-3 after abstention", r.known_top3_after_abstention, GATES.known_top3_after_abstention_min, true),
    row("unknown false-suggestion rate", r.unknown_false_suggestion_rate, GATES.unknown_false_suggestion_rate_max, false),
    row("accepted top-1 precision", r.accepted_top1_precision, GATES.accepted_top1_precision_min, true),
    row("known coverage (accepted)", r.known_coverage, GATES.known_coverage_min, true),
  ];
}
