// Step 8 — model comparison on the DEVELOPMENT partition only. Never reads the final partition.
//   npx tsx eval/reid/08-benchmark.ts
// Output: .data/reid/work/benchmark.dev.json  (everything 09-freeze.ts and the evidence export need)
//
// What is compared (all with the app's ranking rule, rankCandidates in src/lib/identify.ts):
//   hist                         colour-histogram baseline, whole frame and cat crop
//   dinov2-small  fp32 / q8      CLS token (what the app uses today), mean of patch tokens, CLS+mean; cropped by the detector vs whole frame
//   clip-vit-b32  fp32 / q8      projected image embedding
//   mobilenetv4-conv-small fp32 / q8   class logits (the only output of the published export)
//   post-processing             a fixed linear transform of the vector (lib/transform.ts), fitted without identity labels on the
//                               development reference pool. "centre" (mean removed) is a candidate. PCA whitening ("pca<k>/<power>")
//                               is measured in the cross-fitted check only: thresholds chosen with a whitening fitted on the
//                               evaluated gallery do not carry over to a gallery it has not seen, so it cannot be frozen from here.
//
// Operating points are chosen on development data, so the "in-sample" numbers are optimistic. The cross-validated
// numbers (thresholds chosen on four fifths of the identities, measured on the remaining fifth) are the honest
// development estimate and are what the freeze decision uses.
import path from "node:path";
import { IDENTIFY, rankCandidates, type RefMatch } from "../../src/lib/identify";
import { WORK, dot, has, readJson, rng, round, shuffled, writeJson } from "./lib/common";
import { ENCODERS } from "./lib/encoders";
import { manifestPath, type Manifest } from "./lib/manifest";
import { count, decide, denominators, fitOnDevelopment, floorForUnknownRate, gallery, loadEmb, rankQueries, rates, variantName, vectors, type QueryResult, type Variant } from "./lib/metrics";
import { PROTOCOL, auroc, cfgOf, choose, crossValidated } from "./lib/protocol";
import { saveTransform, transformWorkPath, type Post } from "./lib/transform";

const PARTITION = "dev" as const;
const m = readJson<Manifest>(manifestPath(PARTITION));
const POSTS: Post[] = ["centre"];
const DIAGNOSTIC_POSTS: Post[] = ["centre", "pca64/0.5", "pca64/1", "pca128/0.5", "pca128/1"];
const BASES: Variant[] = [
  { encoder: "dinov2-small.fp32", view: "crop", feature: "cls" },
  { encoder: "dinov2-small.q8", view: "crop", feature: "cls" },
  { encoder: "clip-vit-b32.fp32", view: "crop", feature: "embed" },
];
const allVariants: Variant[] = [
  { encoder: "hist", view: "full", feature: "hist" },
  { encoder: "hist", view: "crop", feature: "hist" },
  ...ENCODERS.flatMap((e): Variant[] => {
    const feats = e.family === "dinov2" ? ["cls", "mean", "cls+mean"] : e.outputs;
    return (["crop", "full"] as const).flatMap((view) => feats.map((feature) => ({ encoder: e.key, view, feature })));
  }),
  // post-processed variants of the cropped primary feature of three encoders
  ...BASES.flatMap((base) => POSTS.map((post): Variant => ({ ...base, post }))),
];
/** An encoder counts only when every photograph of the manifest has been embedded (a partly written cache does not). */
const embedded = new Map<string, boolean>();
const complete = (key: string) => {
  if (!embedded.has(key)) {
    const file = path.join(WORK, "emb", PARTITION, `${key}.json`);
    embedded.set(key, has(file) && (() => { const e = loadEmb(PARTITION, key); return m.items.every((i) => !!e[i.key]); })());
  }
  return embedded.get(key)!;
};
const variants = allVariants.filter((v) => complete(v.encoder));
const missing = ["hist", ...ENCODERS.map((e) => e.key)].filter((k) => !complete(k));
if (missing.length) console.warn(`[benchmark] no development embeddings for: ${missing.join(", ")} — run 06-embed.ts --partition dev`);

const D = denominators(m);
const G = D.gallery_identities;
const r4 = (x: number | null) => (x === null ? null : round(x, 4));
const pick = (r: ReturnType<typeof rates>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, r4(v as number | null)]));

// ── self-check: decide() must reproduce rankCandidates() exactly ─────────────────────────────────────────────────────
{
  const v = variants.find((x) => x.encoder !== "hist") ?? variants[0];
  const vec = vectors(PARTITION, v);
  const refs = gallery(m, PROTOCOL.comparison_cap);
  const res = rankQueries(m, vec, PROTOCOL.comparison_cap, refs);
  for (const cfg of [IDENTIFY, cfgOf(0.5, 0.6, 0.02), cfgOf(0.3, 0.3, 0)]) {
    for (const r of res) {
      const matches: RefMatch[] = refs.map((x) => ({ catId: x.identity, photoId: x.key, similarity: dot(vec(r.key), vec(x.key)) }));
      const app = rankCandidates(matches, cfg);
      const mine = decide(r, cfg);
      const same = app.length === mine.shown.length && app.every((a, i) => a.catId === mine.shown[i].identity) && (app[0]?.band === "closer") === mine.accepted;
      if (!same) throw new Error(`decide() disagrees with rankCandidates() for ${r.key} at ${JSON.stringify(cfg)}`);
    }
  }
  console.log(`[benchmark] self-check passed: decide() == rankCandidates() on ${res.length} queries × 3 configurations`);
}

// ── comparison table ─────────────────────────────────────────────────────────────────────────────────────────────────
const table = variants.map((v) => {
  const transform = fitOnDevelopment(v);
  if (transform) saveTransform(transformWorkPath(v.encoder, v.view, v.feature, v.post!), transform);
  const vec = vectors(PARTITION, v, transform);
  const results = rankQueries(m, vec, PROTOCOL.comparison_cap);
  const cfg = choose(results);
  const inSample = rates(count(results, cfg));
  const atGate = rates(count(results, cfgOf(floorForUnknownRate(results, 0.1), 2, 0)));
  const cv = crossValidated(results);
  const byCap = PROTOCOL.caps.map((cap) => {
    const res = rankQueries(m, vec, cap);
    const c = choose(res);
    const r = rates(count(res, c));
    return { cap, references_in_gallery: gallery(m, cap).length, raw_top1: r4(r.raw_top1), raw_top3: r4(r.raw_top3), floor: c.floor, known_top3_after_abstention: r4(r.known_top3_after_abstention), unknown_false_suggestion_rate: r4(r.unknown_false_suggestion_rate), auroc: r4(auroc(res)) };
  });
  return {
    variant: variantName(v), ...v,
    raw_top1: r4(inSample.raw_top1), raw_top3: r4(inSample.raw_top3), auroc_correct_known_vs_unknown: r4(auroc(results)),
    known_top3_at_unknown_rate_10pct_in_sample: r4(atGate.known_top3_after_abstention),
    chosen_in_sample: { floor: cfg.floor, strong: cfg.strong, margin: cfg.margin, accept_rule_found: cfg.accept_rule_found, ...pick(inSample) },
    cross_validated: cv,
    by_cap: byCap,
  };
});

// ── the app as it is today: DINOv2-small fp32, CLS, cropped, every reference admitted, thresholds 0.62 / 0.72 / 0.05 ───
const current: Variant = { encoder: "dinov2-small.fp32", view: "crop", feature: "cls" };
const currentApp = complete("dinov2-small.fp32")
  ? (() => {
      const res = rankQueries(m, vectors(PARTITION, current), 8);
      return { variant: variantName(current), cap: "8 (the whole reference pool; the app has no cap)", thresholds: IDENTIFY, counts: count(res, IDENTIFY), rates: pick(rates(count(res, IDENTIFY))) };
    })()
  : null;

// ── reference-count sensitivity: does a cat with more reference photographs attract more (false) matches? ───────────
function bias(v: Variant) {
  const vec = vectors(PARTITION, v);
  const refs = gallery(m, 8);
  const refCount = new Map<string, number>();
  for (const r of refs) refCount.set(r.identity, (refCount.get(r.identity) ?? 0) + 1);
  const res = rankQueries(m, vec, 8, refs);
  const falseWins = new Map<string, number>();
  let n = 0;
  for (const r of res) {
    const top = r.ranked[0];
    if (!top || top.identity === r.identity) continue;
    falseWins.set(top.identity, (falseWins.get(top.identity) ?? 0) + 1);
    n++;
  }
  const buckets = [[1, 2], [3, 5], [6, 8]].map(([lo, hi]) => {
    const ids = [...refCount].filter(([, c]) => c >= lo && c <= hi).map(([id]) => id);
    const wins = ids.reduce((s, id) => s + (falseWins.get(id) ?? 0), 0);
    return { references: `${lo}-${hi}`, identities: ids.length, false_top1_wins: wins, wins_per_identity: ids.length ? round(wins / ids.length, 3) : null, share_of_gallery_identities: round(ids.length / refCount.size, 3), share_of_false_wins: n ? round(wins / n, 3) : null };
  });
  // Spearman rank correlation between an identity's reference count and its number of false top-1 wins
  const ids = [...refCount.keys()];
  const rank = (vals: number[]) => { const o = vals.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array<number>(vals.length); for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let t = i; t < j; t++) r[o[t][1]] = (i + j - 1) / 2; i = j; } return r; };
  const a = rank(ids.map((id) => refCount.get(id)!)), b = rank(ids.map((id) => falseWins.get(id) ?? 0));
  const mean = (x: number[]) => x.reduce((s, y) => s + y, 0) / x.length;
  const ma = mean(a), mb = mean(b);
  const cov = a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0);
  const spearman = cov / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0) || 1);
  // the same count under each cap: how concentrated are false wins once every identity is limited to `cap` references?
  const underCap = PROTOCOL.caps.map((cap) => {
    const g = gallery(m, cap);
    const rc = new Map<string, number>();
    for (const r of g) rc.set(r.identity, (rc.get(r.identity) ?? 0) + 1);
    const rr = rankQueries(m, vec, cap, g).filter((r) => r.ranked[0] && r.ranked[0].identity !== r.identity);
    const full = rr.filter((r) => rc.get(r.ranked[0].identity) === Math.max(...rc.values())).length;
    const idsAtMax = [...rc.values()].filter((c) => c === Math.max(...rc.values())).length;
    return { cap, false_top1: rr.length, won_by_identities_at_the_cap: full, identities_at_the_cap_share_of_gallery: round(idsAtMax / rc.size, 3), share_of_false_wins: rr.length ? round(full / rr.length, 3) : null };
  });
  return { variant: variantName(v), uncapped_pool: 8, queries_with_a_wrong_top1: n, buckets, spearman_reference_count_vs_false_wins: round(spearman, 3), under_cap: underCap };
}

// ── same-session diagnostic: NOT an independent test; shows how much a burst-mate in the gallery inflates accuracy ────
function sameSession(v: Variant) {
  const vec = vectors(PARTITION, v);
  const refs = gallery(m, 8);
  const bySession = new Map<string, number>();
  for (const r of refs) bySession.set(`${r.identity}/${r.session}`, (bySession.get(`${r.identity}/${r.session}`) ?? 0) + 1);
  const probes = refs.filter((r) => (bySession.get(`${r.identity}/${r.session}`) ?? 0) >= 2);
  let top1 = 0;
  for (const p of probes) {
    const matches: RefMatch[] = refs.filter((r) => r.key !== p.key).map((r) => ({ catId: r.identity, photoId: r.key, similarity: dot(vec(p.key), vec(r.key)) }));
    if (rankCandidates(matches, { floor: -2, strong: 2, margin: 0, maxCandidates: 1 })[0]?.catId === p.identity) top1++;
  }
  return { variant: variantName(v), probes: probes.length, top1: round(top1 / (probes.length || 1), 4), note: "each probe is a reference photograph matched against the gallery minus itself, with at least one photograph from its own capture session still in the gallery" };
}

// ── cross-fitted check of the post-processing ────────────────────────────────────────────────────────────────────────
// Two questions, answered on half galleries (gallery identities halved at random, both ways, three times):
//   1. Is the gain real when the transform is fitted on OTHER identities than the ones tested?        → "unseen" columns
//   2. Does a floor chosen while the transform was fitted ON the tested gallery (as in the table above, and as any
//      freeze from development data would do) still let only 5% of unknowns through once the transform has NOT seen
//      the gallery (as on the final partition and in the app)?                                         → "transfer" columns
// Galleries are half size, so these rows are comparable with each other, not with the table above.
function crossFit(base: Variant) {
  const galleryIds = [...new Set(m.items.filter((i) => i.role === "reference").map((i) => i.identity))].sort();
  const unknownKeys = m.items.filter((i) => i.role === "unknown_query").map((i) => i.key).sort();
  type Part = { unseen: QueryResult[]; floorSeen: number; floorUnseen: number };
  const pooled = new Map<string, Part[]>();
  for (let rep = 0; rep < 3; rep++) {
    const half = new Set(shuffled(galleryIds, rng(20261224 + 10 * rep)).slice(0, Math.floor(galleryIds.length / 2)));
    const uHalf = new Set(shuffled(unknownKeys, rng(20261225 + 10 * rep)).slice(0, Math.floor(unknownKeys.length / 2)));
    for (const fold of [0, 1]) {
      const test = (id: string) => half.has(id) === (fold === 1);
      const sub: Manifest = { ...m, items: m.items.filter((i) => (i.role === "unknown_query" ? uHalf.has(i.key) === (fold === 1) : test(i.identity))) };
      for (const post of ["none", ...DIAGNOSTIC_POSTS] as Post[]) {
        const v: Variant = { ...base, post };
        const unseen = rankQueries(sub, vectors(PARTITION, v, post === "none" ? null : fitOnDevelopment(v, (id) => !test(id), `${rep}/${fold}/other`)), PROTOCOL.comparison_cap);
        const seen = post === "none" ? unseen : rankQueries(sub, vectors(PARTITION, v, fitOnDevelopment(v, test, `${rep}/${fold}/same`)), PROTOCOL.comparison_cap);
        pooled.set(post, [...(pooled.get(post) ?? []), { unseen, floorSeen: floorForUnknownRate(seen, PROTOCOL.floor_target_unknown_rate), floorUnseen: floorForUnknownRate(unseen, PROTOCOL.floor_target_unknown_rate) }]);
      }
    }
  }
  const mean = (x: number[]) => x.reduce((s, y) => s + y, 0) / x.length;
  return {
    base: variantName(base), repeats: 3, folds: 2, gallery_identities_per_fold: Math.floor(galleryIds.length / 2),
    rows: [...pooled].map(([post, parts]) => {
      const all = parts.flatMap((x) => x.unseen);
      const known = all.filter((r) => r.known).length, unknown = all.length - known;
      const at = (target: number) => { const f = floorForUnknownRate(all, target); return round(parts.reduce((s, x) => s + count(x.unseen, cfgOf(f, 2, 0)).shown_top3, 0) / known, 4); };
      const c = count(all, cfgOf(-2, 2, 0));
      const carried = parts.map((x) => count(x.unseen, cfgOf(x.floorSeen, 2, 0)));
      const transferRate = round(carried.reduce((s, x) => s + x.unknown_any_suggestion, 0) / unknown, 4);
      return {
        post, raw_top1: round(c.raw_top1 / c.known, 4), raw_top3: round(c.raw_top3 / c.known, 4), auroc: round(auroc(all), 4),
        known_top3_at_unknown_rate_5pct: at(0.05), known_top3_at_unknown_rate_10pct: at(0.1),
        floor_when_transform_fitted_on_the_gallery: round(mean(parts.map((x) => x.floorSeen)), 3), floor_when_gallery_unseen: round(mean(parts.map((x) => x.floorUnseen)), 3),
        unknown_rate_when_the_first_floor_meets_an_unseen_gallery: transferRate,
        thresholds_transfer: Math.abs(transferRate - PROTOCOL.floor_target_unknown_rate) <= PROTOCOL.transfer_tolerance,
      };
    }),
  };
}
const crossFitted = BASES.filter((b) => !b.encoder.endsWith(".q8") && complete(b.encoder)).map(crossFit);

const interesting = variants.filter((v) => !v.post).filter((v) => v.view === "crop" && (v.feature === "cls" || v.feature === "embed" || v.feature === "logits" || v.feature === "hist" || v.feature === "cls+mean") && !v.encoder.endsWith(".q8"));
const prepIndex = readJson<Record<string, { usedCrop: boolean; cats: number; people: number }>>(path.join(WORK, "prep", PARTITION, "index.json"));
const roleOf = new Map(m.items.map((i) => [i.key, i.role]));
const detector = (["reference", "query", "unknown_query"] as const).map((role) => {
  const keys = Object.keys(prepIndex).filter((k) => roleOf.get(k) === role);
  return { role, photographs: keys.length, no_cat_found_whole_frame_used: keys.filter((k) => prepIndex[k].cats === 0).length, more_than_one_cat_most_confident_box_used: keys.filter((k) => prepIndex[k].cats > 1).length, person_detected: keys.filter((k) => prepIndex[k].people > 0).length };
});

const out = {
  partition: PARTITION,
  generated_at: new Date().toISOString(),
  protocol: PROTOCOL,
  denominators: D,
  random_baseline: { top1: round(1 / G, 4), top3: round(3 / G, 4), note: "chance of the true cat appearing among k uniformly random gallery identities" },
  detector,
  table,
  current_app: currentApp,
  post_processing_cross_fitted: crossFitted,
  reference_count_sensitivity: interesting.map(bias),
  same_session_diagnostic: interesting.map(sameSession),
};
writeJson(path.join(WORK, "benchmark.dev.json"), out);

const p = (x: number | null | undefined) => (x === null || x === undefined ? "  n/a" : `${(x * 100).toFixed(1).padStart(5)}%`);
console.log(`\n[benchmark] development partition: ${G} gallery identities, ${D.known_queries} known queries, ${D.unknown_queries} unknown queries; random top-1 ${p(1 / G)}, top-3 ${p(3 / G)}`);
console.log("variant".padEnd(52) + " top1   top3   AUROC  | CV: top3@abst  unkFSR  accPrec  cover | floor strong margin");
for (const t of table) {
  const cv = t.cross_validated.rates as Record<string, number | null>;
  console.log(`${t.variant.padEnd(52)} ${p(t.raw_top1)} ${p(t.raw_top3)} ${p(t.auroc_correct_known_vs_unknown)} |     ${p(cv.known_top3_after_abstention)}  ${p(cv.unknown_false_suggestion_rate)}  ${p(cv.accepted_top1_precision)} ${p(cv.known_coverage)} | ${t.chosen_in_sample.floor.toFixed(3)} ${t.chosen_in_sample.strong.toFixed(3)} ${t.chosen_in_sample.margin.toFixed(2)}`);
}
for (const cf of crossFitted) {
  console.log(`[benchmark] cross-fitted post-processing, ${cf.base} (half galleries of ${cf.gallery_identities_per_fold}):`);
  for (const r of cf.rows) console.log(`   ${r.post.padEnd(12)} top1 ${p(r.raw_top1)} top3 ${p(r.raw_top3)} AUROC ${r.auroc.toFixed(3)} top3@FSR5 ${p(r.known_top3_at_unknown_rate_5pct)} top3@FSR10 ${p(r.known_top3_at_unknown_rate_10pct)} | floor seen ${r.floor_when_transform_fitted_on_the_gallery} unseen ${r.floor_when_gallery_unseen} → unknown rate ${p(r.unknown_rate_when_the_first_floor_meets_an_unseen_gallery)} ${r.thresholds_transfer ? "transfers" : "DOES NOT TRANSFER"}`);
}
if (currentApp) console.log(`[benchmark] app as shipped (${currentApp.variant}, thresholds ${JSON.stringify(IDENTIFY)}): ${JSON.stringify(currentApp.rates)}`);
