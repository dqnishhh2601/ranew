// The frozen decision rule (F1). Pure and deterministic; types follow src/lib/identify.ts.
//
// Four outcomes, in this order:
//   cannot_assess   no cat was found, or the photograph is too small / blurred / dark / washed out to compare
//   no_clear_match  the best cat is below the similarity floor, or the show score is below its threshold
//   possible        up to three cats are listed as possible candidates (each must itself reach the similarity floor)
//   suggested       as "possible", and the first candidate is highlighted
// "show" and "accept" are weighted sums of the best score and its lead over the runner-up, compared with thresholds
// fixed on development data. They are not probabilities and must never be shown to a person.
import { judgeQuality, type QualityAdvice, type QualityIssue, type QualityLimits, type QualityMeasures } from "./quality";
import { scoreCats, scoreFeatures, type Aggregation, type CatScore, type RefMatch } from "./scoring";

export interface Linear { weights: { s1: number; margin: number }; bias: number }
export interface DecisionConfig {
  similarityFloor: number;
  show: Linear; showThreshold: number;
  accept: Linear; acceptThreshold: number | null;
  maxCandidates: number;
  aggregation: Aggregation;
}
export interface Candidate { catId: string; score: number; bestPhotoId: string; refs: number; band: "closer" | "possible" }
export type Decision =
  | { outcome: "cannot_assess"; reason: "no_cat" | QualityIssue; advice: QualityAdvice[]; candidates: [] }
  | { outcome: "no_clear_match"; candidates: []; advice: QualityAdvice[]; similarLooking: Candidate[] }
  | { outcome: "possible" | "suggested"; candidates: Candidate[]; advice: QualityAdvice[] };

const linear = (m: Linear, s1: number, margin: number) => m.weights.s1 * s1 + m.weights.margin * margin + m.bias;
const asCandidate = (c: CatScore, band: Candidate["band"]): Candidate => ({ catId: c.catId, score: c.score, bestPhotoId: c.bestPhotoId, refs: c.refs, band });

export interface DecideInput {
  /** Similarities between the photograph and every admitted reference (api.match_refs rows). */
  matches: readonly RefMatch[];
  /** Cat boxes the detector found. 0 → cannot_assess("no_cat"). More than one is the caller's business (the app asks the person to crop). */
  catsFound: number;
  /** Measurements from quality.ts measureQuality(); omit to skip the quality rule. */
  quality?: QualityMeasures;
}

export function decide(input: DecideInput, cfg: DecisionConfig, limits?: QualityLimits): Decision {
  if (input.catsFound === 0) return { outcome: "cannot_assess", reason: "no_cat", advice: ["move_closer_or_crop"], candidates: [] };
  const verdict = input.quality && limits ? judgeQuality(input.quality, limits) : { assessable: true, issues: [] as QualityIssue[], advice: [] as QualityAdvice[] };
  if (!verdict.assessable) return { outcome: "cannot_assess", reason: verdict.issues[0], advice: verdict.advice, candidates: [] };
  const ranked = scoreCats(input.matches, cfg.aggregation);
  const f = scoreFeatures(ranked);
  const nearest = ranked.slice(0, cfg.maxCandidates).map((c) => asCandidate(c, "possible"));
  if (!f) return { outcome: "no_clear_match", candidates: [], advice: verdict.advice, similarLooking: [] };
  const open = f.s1 >= cfg.similarityFloor && linear(cfg.show, f.s1, f.margin) >= cfg.showThreshold;
  if (!open) return { outcome: "no_clear_match", candidates: [], advice: verdict.advice, similarLooking: nearest };
  const highlighted = cfg.acceptThreshold !== null && linear(cfg.accept, f.s1, f.margin) >= cfg.acceptThreshold;
  const shown = ranked.filter((c) => c.score >= cfg.similarityFloor).slice(0, cfg.maxCandidates);
  return { outcome: highlighted ? "suggested" : "possible", advice: verdict.advice, candidates: shown.map((c, i) => asCandidate(c, i === 0 && highlighted ? "closer" : "possible")) };
}
