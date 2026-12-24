// Retrieval and open-set metrics. Ranking is done by the app's own rule (src/lib/identify.ts → rankCandidates):
// per-identity best cosine over the admitted references, a floor below which nothing is suggested, at most three
// suggestions, and a "closer match" band that needs a higher score and a lead over the runner-up.
import path from "node:path";
import { rankCandidates, type IdentifyConfig, type RefMatch } from "../../../src/lib/identify";
import { WORK, dot, readJson, rng, unit } from "./common";
import { manifestPath, type Manifest, type ManifestItem, type Partition } from "./manifest";
import { apply, fit, type Post, type Transform } from "./transform";

export type View = "full" | "crop";
export interface Variant { encoder: string; view: View; feature: string; /** Fixed linear post-processing (lib/transform.ts); absent or "none" = the raw unit vector. */ post?: Post }
export const variantName = (v: Variant) => `${v.encoder} · ${v.view} · ${v.feature}${v.post && v.post !== "none" ? ` · ${v.post}` : ""}`;

type EmbFile = Record<string, { full: Record<string, number[]>; crop: Record<string, number[]>; msFull: number; msCrop: number }>;
const embCache = new Map<string, EmbFile>();
export function loadEmb(partition: Partition, encoder: string): EmbFile {
  const k = `${partition}/${encoder}`;
  if (!embCache.has(k)) embCache.set(k, readJson<EmbFile>(path.join(WORK, "emb", partition, `${encoder}.json`)));
  return embCache.get(k)!;
}
/** Raw unit vector of one photograph. "a+b" concatenates unit vectors a and b (cosine becomes the mean of the two cosines). */
export function rawVectors(partition: Partition, v: Variant): (key: string) => number[] {
  const emb = loadEmb(partition, v.encoder);
  const parts = v.feature.split("+");
  return (key) => {
    const e = emb[key];
    if (!e) throw new Error(`no ${v.encoder} embedding for ${key}`);
    return parts.length === 1 ? e[v.view][parts[0]] : unit(parts.flatMap((p) => e[v.view][p]));
  };
}

/**
 * The post-processing transform of a variant, fitted on the DEVELOPMENT reference pool (every reference photograph of
 * the development manifest; no query, no final photograph). `only` restricts the fit to some identities (cross-fitting).
 */
export function fitOnDevelopment(v: Variant, only?: (identity: string) => boolean, subsetKey?: string): Transform | null {
  if (!v.post || v.post === "none") return null;
  const m = readJson<Manifest>(manifestPath("dev"));
  const raw = rawVectors("dev", v);
  const items = m.items.filter((i) => i.role === "reference" && (!only || only(i.identity)));
  return fit(v.post, items.map((i) => raw(i.key)), only ? "a subset of the development reference pool (cross-fitting)" : "development reference pool", `${v.encoder}|${v.view}|${v.feature}|${only ? subsetKey ?? Math.random() : "all"}`);
}

/** Vector for one photograph under a variant. A transform is never fitted on the final partition: pass the frozen one. */
export function vectors(partition: Partition, v: Variant, transform?: Transform | null): (key: string) => number[] {
  const raw = rawVectors(partition, v);
  if (transform === undefined) {
    if (partition === "final" && v.post && v.post !== "none") throw new Error("the final partition needs the frozen transform file; it is never fitted there");
    transform = fitOnDevelopment(v);
  }
  const cache = new Map<string, number[]>();
  return (key) => {
    let out = cache.get(key);
    if (!out) { out = apply(transform ?? null, raw(key)); cache.set(key, out); }
    return out;
  };
}

export interface QueryResult {
  key: string;
  /** True identity for a known query; for an unknown query, its (never enrolled) identity. */
  identity: string;
  known: boolean;
  /** Best-first identities with their score, no floor applied (top 5). */
  ranked: { identity: string; score: number; photo: string }[];
}

const NO_FLOOR: IdentifyConfig = { floor: -2, strong: 2, margin: 0, maxCandidates: 5 };

/** References admitted under a cap: the first `cap` of each identity in the manifest's fixed admission order. */
export const gallery = (m: Manifest, cap: number): ManifestItem[] => m.items.filter((i) => i.role === "reference" && (i.order ?? 0) < cap);

export function rankQueries(m: Manifest, vec: (key: string) => number[], cap: number, refs = gallery(m, cap)): QueryResult[] {
  return m.items.filter((i) => i.role !== "reference").map((q) => {
    const qv = vec(q.key);
    const matches: RefMatch[] = refs.map((r) => ({ catId: r.identity, photoId: r.key, similarity: dot(qv, vec(r.key)) }));
    return { key: q.key, identity: q.identity, known: q.role === "query", ranked: rankCandidates(matches, NO_FLOOR).map((r) => ({ identity: r.catId, score: r.score, photo: r.bestPhotoId })) };
  });
}

export interface Decision { shown: { identity: string; score: number }[]; accepted: boolean }
/** The same decision rankCandidates() makes, applied to an already ranked list (checked against it in 08-benchmark). */
export function decide(r: QueryResult, cfg: IdentifyConfig): Decision {
  const shown = r.ranked.filter((x) => x.score >= cfg.floor).slice(0, cfg.maxCandidates);
  const accepted = shown.length > 0 && shown[0].score >= cfg.strong && (shown.length === 1 || shown[0].score - shown[1].score >= cfg.margin);
  return { shown, accepted };
}

export interface Counts {
  known: number; unknown: number;
  raw_top1: number; raw_top3: number;
  shown_top1: number; shown_top3: number; known_nothing_shown: number; known_wrong_only: number;
  accepted_known: number; accepted_known_correct: number;
  unknown_any_suggestion: number; accepted_unknown: number;
}
export function count(results: QueryResult[], cfg: IdentifyConfig): Counts {
  const c: Counts = { known: 0, unknown: 0, raw_top1: 0, raw_top3: 0, shown_top1: 0, shown_top3: 0, known_nothing_shown: 0, known_wrong_only: 0, accepted_known: 0, accepted_known_correct: 0, unknown_any_suggestion: 0, accepted_unknown: 0 };
  for (const r of results) {
    const d = decide(r, cfg);
    if (r.known) {
      c.known++;
      if (r.ranked[0]?.identity === r.identity) c.raw_top1++;
      if (r.ranked.slice(0, 3).some((x) => x.identity === r.identity)) c.raw_top3++;
      const hit = d.shown.some((x) => x.identity === r.identity);
      if (d.shown[0]?.identity === r.identity) c.shown_top1++;
      if (hit) c.shown_top3++;
      if (!d.shown.length) c.known_nothing_shown++;
      else if (!hit) c.known_wrong_only++;
      if (d.accepted) { c.accepted_known++; if (d.shown[0].identity === r.identity) c.accepted_known_correct++; }
    } else {
      c.unknown++;
      if (d.shown.length) c.unknown_any_suggestion++;
      if (d.accepted) c.accepted_unknown++;
    }
  }
  return c;
}

export interface Rates {
  raw_top1: number; raw_top3: number;
  /** True cat among the suggestions shown, over ALL known queries (a query shown nothing counts as a miss). */
  known_top3_after_abstention: number;
  known_top1_after_abstention: number;
  /** Unknown queries shown any suggestion, over all unknown queries. */
  unknown_false_suggestion_rate: number;
  /** Correct among known queries whose first suggestion reached the "closer match" band. */
  accepted_top1_precision: number | null;
  /** Known queries whose first suggestion reached the "closer match" band, over all known queries. */
  known_coverage: number;
  /** As accepted_top1_precision, but unknown queries that reached the band count as errors (depends on the known:unknown mix). */
  accepted_precision_open_set: number | null;
  unknown_accepted_rate: number;
}
export function rates(c: Counts): Rates {
  const div = (a: number, b: number) => (b ? a / b : 0);
  return {
    raw_top1: div(c.raw_top1, c.known), raw_top3: div(c.raw_top3, c.known),
    known_top3_after_abstention: div(c.shown_top3, c.known), known_top1_after_abstention: div(c.shown_top1, c.known),
    unknown_false_suggestion_rate: div(c.unknown_any_suggestion, c.unknown),
    accepted_top1_precision: c.accepted_known ? c.accepted_known_correct / c.accepted_known : null,
    known_coverage: div(c.accepted_known, c.known),
    accepted_precision_open_set: c.accepted_known + c.accepted_unknown ? c.accepted_known_correct / (c.accepted_known + c.accepted_unknown) : null,
    unknown_accepted_rate: div(c.accepted_unknown, c.unknown),
  };
}

export const GRID = Array.from({ length: 181 }, (_, i) => +(0.1 + i * 0.005).toFixed(3));

/** Smallest floor on the grid at which no more than `target` of the unknown queries are shown a suggestion. */
export function floorForUnknownRate(results: QueryResult[], target: number): number {
  const top = results.filter((r) => !r.known).map((r) => r.ranked[0]?.score ?? -1);
  for (const f of GRID) if (top.filter((s) => s >= f).length / (top.length || 1) <= target) return f;
  return GRID[GRID.length - 1];
}

/** "Closer match" band: the (strong, margin) pair with the largest known coverage whose open-set precision is at least `minPrecision`. */
export function bestAcceptRule(results: QueryResult[], floor: number, minPrecision: number, maxUnknownAccepted = 1): { strong: number; margin: number; coverage: number; precision: number | null; openSetPrecision: number | null } | null {
  let best: ReturnType<typeof bestAcceptRule> = null;
  for (const strong of GRID.filter((g) => g >= floor)) {
    for (const margin of [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1]) {
      const r = rates(count(results, { floor, strong, margin, maxCandidates: 3 }));
      if (r.accepted_precision_open_set === null || r.accepted_precision_open_set < minPrecision || r.unknown_accepted_rate > maxUnknownAccepted) continue;
      // prefer more coverage; on a tie prefer the stricter rule (higher strong, then larger margin)
      if (!best || r.known_coverage > best.coverage + 1e-9 || (Math.abs(r.known_coverage - best.coverage) < 1e-9 && (strong > best.strong || (strong === best.strong && margin > best.margin)))) {
        best = { strong, margin, coverage: r.known_coverage, precision: r.accepted_top1_precision, openSetPrecision: r.accepted_precision_open_set };
      }
    }
  }
  return best;
}

/** Percentile bootstrap, resampling IDENTITIES (known and unknown separately) with their queries; the gallery is fixed. */
export function bootstrap(results: QueryResult[], cfg: IdentifyConfig, B = 2000, seed = 20261224): Record<keyof Rates, [number, number] | null> {
  const group = (known: boolean) => {
    const m = new Map<string, QueryResult[]>();
    for (const r of results.filter((x) => x.known === known)) m.set(r.identity, [...(m.get(r.identity) ?? []), r]);
    return [...m.values()];
  };
  const K = group(true), U = group(false);
  const rand = rng(seed);
  const draws: Rates[] = [];
  for (let b = 0; b < B; b++) {
    const sample: QueryResult[] = [];
    for (let i = 0; i < K.length; i++) sample.push(...K[Math.floor(rand() * K.length)]);
    for (let i = 0; i < U.length; i++) sample.push(...U[Math.floor(rand() * U.length)]);
    draws.push(rates(count(sample, cfg)));
  }
  const out = {} as Record<keyof Rates, [number, number] | null>;
  for (const k of Object.keys(draws[0]) as (keyof Rates)[]) {
    const v = draws.map((d) => d[k]).filter((x): x is number => x !== null).sort((a, b) => a - b);
    out[k] = v.length < B * 0.5 ? null : [v[Math.floor(0.025 * (v.length - 1))], v[Math.ceil(0.975 * (v.length - 1))]];
  }
  return out;
}

/** Real denominators of a manifest. */
export function denominators(m: Manifest) {
  const enrolled = m.identities.filter((i) => i.kind === "enrolled");
  const n = (role: ManifestItem["role"]) => m.items.filter((i) => i.role === role).length;
  return {
    gallery_identities: m.identities.filter((i) => i.kind !== "unknown").length,
    enrolled_identities: enrolled.length,
    enrolled_identities_with_2_or_more_queries: enrolled.filter((i) => i.queries >= 2).length,
    distractor_identities: m.identities.filter((i) => i.kind === "distractor").length,
    unknown_identities: m.identities.filter((i) => i.kind === "unknown").length,
    reference_pool_photographs: n("reference"),
    known_queries: n("query"),
    unknown_queries: n("unknown_query"),
  };
}
