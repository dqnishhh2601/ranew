// Step 9 — FREEZE. Applies the pre-declared selection rule (lib/protocol.ts) to the development benchmark and writes
// eval/reid/frozen.json. After this file exists the final partition may be prepared, embedded and scored — once.
//   npx tsx eval/reid/09-freeze.ts
// Refuses to overwrite an existing frozen.json: a later change of model, crop, cap or threshold is exploratory and
// must be reported as such, not written over the frozen configuration.
import path from "node:path";
import { WORK, has, readJson, round, writeJson } from "./lib/common";
import { DETECTOR, ENCODERS, encoder } from "./lib/encoders";
import { fileSha, type Frozen, type FrozenConfig } from "./lib/frozen";
import { FROZEN, manifestPath, type Manifest } from "./lib/manifest";
import { count, denominators, fitOnDevelopment, rankQueries, rates, variantName, vectors, type Variant } from "./lib/metrics";
import { GATES, PROTOCOL, choose, crossValidated, gateTable, rounded } from "./lib/protocol";
import { saveTransform, transformFrozenPath } from "./lib/transform";

if (has(FROZEN)) throw new Error("eval/reid/frozen.json already exists. The configuration is frozen; it is not rewritten.");
const benchPath = path.join(WORK, "benchmark.dev.json");
if (!has(benchPath)) throw new Error("run 08-benchmark.ts first");
interface Row extends Variant { variant: string; cross_validated: { rates: Record<string, number | null> } }
const bench = readJson<{ table: Row[]; generated_at: string; post_processing_cross_fitted: { base: string; rows: { post: string; thresholds_transfer: boolean; unknown_rate_when_the_first_floor_meets_an_unseen_gallery: number }[] }[] }>(benchPath);
const modelFiles = readJson<Record<string, { bytes: number; sha256: string }>>(path.join(WORK, "models.json"));
const modelOf = (key: string) => { const e = encoder(key); return modelFiles[`${e.repo}/${e.file}`]; };
const m = readJson<Manifest>(manifestPath("dev"));
const rel = (p: string) => path.relative(process.cwd(), p).split(path.sep).join("/");

// ── model selection by the protocol's rule ──────────────────────────────────────────────────────────────────────────
const SHIPPED: Variant = { encoder: "dinov2-small.fp32", view: "crop", feature: "cls" };
const same = (r: Variant, v: Variant) => r.encoder === v.encoder && r.view === v.view && r.feature === v.feature && (r.post ?? "none") === (v.post ?? "none");
const primary = (r: Row) => r.cross_validated.rates.known_top3_after_abstention ?? 0;
// a post-processed variant is eligible only when its thresholds transfer (protocol: post_processing_rule); a quantised
// encoder is judged by the check made on its float sibling
const transfers = (r: Row) => {
  if (!r.post || r.post === "none") return true;
  const base = variantName({ encoder: r.encoder.replace(/\.q8$/, ".fp32"), view: r.view, feature: r.feature });
  return bench.post_processing_cross_fitted.find((c) => c.base === base)?.rows.find((x) => x.post === r.post)?.thresholds_transfer === true;
};
const eligible = bench.table.filter((r) => r.encoder !== "hist" && transfers(r));
const notEligible = bench.table.filter((r) => r.encoder !== "hist" && !transfers(r)).map((r) => r.variant);
const best = eligible.reduce((a, b) => (primary(b) > primary(a) ? b : a));
const near = eligible.filter((r) => primary(best) - primary(r) <= 0.02 + 1e-9);
const size = (r: Row) => modelOf(r.encoder).bytes;
// Rule: "a variant within 2 points of the best is preferred when it is the model the app already ships (no migration)
// or, failing that, when its model file is smaller".
//   1. the exact shipped variant (same model, same feature, no post-processing): nothing in the app changes;
//   2. else the shipped MODEL (same model file, same input, same feature layer) with a fixed post-processing of its
//      vector: no new weights, and stored vectors can be converted by arithmetic without running the model again;
//   3. else the smallest model file.
const shippedExact = near.find((r) => same(r, SHIPPED));
const shippedModel = near.filter((r) => r.encoder === SHIPPED.encoder && r.view === SHIPPED.view && r.feature === SHIPPED.feature).sort((a, b) => primary(b) - primary(a))[0];
const smallest = near.reduce((a, b) => (size(b) < size(a) || (size(b) === size(a) && primary(b) > primary(a)) ? b : a));
const selected = shippedExact ?? shippedModel ?? smallest;
const pc = (x: number) => `${(x * 100).toFixed(1)}%`;
const others = near.filter((r) => r !== selected).map((r) => `${r.variant} (${pc(primary(r))}, ${(size(r) / 2 ** 20).toFixed(1)} MiB)`).join("; ");
const reason = shippedExact ? (selected === best ? "the shipped variant has the highest primary metric" : `the shipped variant is within 2 points of the best (${best.variant}: ${pc(primary(best))} vs ${pc(primary(selected))}) and needs no change`)
  : shippedModel ? `${selected.variant} has ${selected === best || primary(selected) === primary(best) ? "the highest" : "within 2 points of the highest"} primary metric (${pc(primary(selected))}) and uses the model file the app already ships: no new weights, and stored vectors can be converted by arithmetic. The exact shipped variant is more than 2 points behind (${pc(primary(bench.table.find((r) => same(r, SHIPPED))!))}).${others ? ` Also within 2 points, not selected: ${others}.` : ""}`
  : `${selected.variant}: smallest model file within 2 points of the best (${best.variant}: ${pc(primary(best))}); no variant of the shipped model is within 2 points`;

function configure(v: Variant): { config: FrozenConfig; evidence: Record<string, unknown> } {
  const transform = fitOnDevelopment(v);
  const vec = vectors("dev", v, transform);
  // reference cap by the protocol's rule
  const capRows = PROTOCOL.caps.map((cap) => ({ cap, cv_known_top3_after_abstention: crossValidated(rankQueries(m, vec, cap)).rates.known_top3_after_abstention ?? 0 }));
  const bestCap = Math.max(...capRows.map((c) => c.cv_known_top3_after_abstention));
  const cap = capRows.find((c) => bestCap - c.cv_known_top3_after_abstention <= 0.01 + 1e-9)!.cap;
  // thresholds on the whole development partition, by the protocol's floor rule and accept rule
  const results = rankQueries(m, vec, cap);
  const cfg = choose(results);
  const devRates = rates(count(results, cfg));
  const devCv = crossValidated(results);
  const spec = encoder(v.encoder);
  let file: string | null = null, sha: string | null = null;
  if (transform) {
    const out = transformFrozenPath(v.encoder, v.view, v.feature, v.post!);
    saveTransform(out, transform);
    file = rel(out); sha = fileSha(out);
  }
  const post = v.post ?? "none";
  const base = spec.family === "dinov2" ? (v.feature === "cls" ? "CLS token of last_hidden_state, L2-normalised" : v.feature === "mean" ? "mean of the patch tokens of last_hidden_state, L2-normalised" : "CLS token and mean of patch tokens, each L2-normalised, concatenated and L2-normalised again") : `${spec.featureLayer}, L2-normalised`;
  return {
    config: {
      model: {
        encoder: spec.key, repo: spec.repo, dtype: spec.dtype, file: spec.file, file_sha256: modelOf(spec.key).sha256, feature: v.feature, pooling: base,
        post_processing: {
          post, file, file_sha256: sha, dims_out: transform?.dims_out ?? 0,
          description: !transform ? "none — the L2-normalised feature is used as it is"
            : transform.matrix ? `subtract the stored mean, multiply by the stored ${transform.dims_out}×${transform.dims_in} matrix (principal directions divided by standard deviation^${post.split("/")[1]}), L2-normalise. Fitted on ${transform.photographs} development reference photographs, without labels`
            : `subtract the stored mean, L2-normalise. Fitted on ${transform.photographs} development reference photographs, without labels`,
        },
        version_tag: `${spec.repo}:${spec.dtype}:${v.feature}${post === "none" ? "" : `:${post}`}`,
      },
      preprocessing: {
        sanitise: "src/server/images.ts sanitiseImage(buffer, { maxEdge: 1280 }) — rotate by EXIF, strip metadata, re-encode JPEG",
        view: v.view,
        crop: v.view === "crop" ? "worker/models.ts: YOLOS-tiny on a copy with longest edge 512, cat boxes with score >= 0.6, non-maximum suppression, most confident box, margin 0.08; whole frame when no cat is found" : "none — the whole sanitised frame is embedded",
        encoder_input: spec.preprocessing,
      },
      gallery: {
        references_per_identity_cap: cap,
        admission_order: "manifest 'order': round-robin over the identity's reference capture sessions, fixed by seed before any model was run",
        aggregation: "per identity, the best cosine similarity over its admitted references (src/lib/identify.ts rankCandidates)",
        similarity: "cosine (dot product of unit vectors)",
      },
      ranking: { floor: cfg.floor, strong: cfg.strong, margin: cfg.margin, maxCandidates: 3, rule: "src/lib/identify.ts rankCandidates: suggest at most three identities whose score is at or above the floor; the first is a 'closer match' (accepted) when its score is at or above strong and it leads the second shown suggestion by at least margin" },
    },
    evidence: {
      variant: variantName(v), cap_candidates: capRows, cap_selected: cap, accept_rule_found_on_development: cfg.accept_rule_found,
      development_in_sample: { rates: rounded(devRates), gates: gateTable(devRates) },
      development_cross_validated: { counts: devCv.counts, rates: devCv.rates },
    },
  };
}

const chosen: Variant = { encoder: selected.encoder, view: selected.view, feature: selected.feature, post: selected.post };
const main = configure(chosen);
const second = same(chosen, SHIPPED) ? null : configure(SHIPPED);
const finalManifest = manifestPath("final");
const frozen: Frozen = {
  frozen_at: new Date().toISOString(),
  status: "FROZEN before the final partition was prepared, embedded or scored. Nothing below may change; later variations are exploratory.",
  ...main.config,
  detector: { repo: DETECTOR.repo, file: DETECTOR.file, file_sha256: modelFiles[`${DETECTOR.repo}/${DETECTOR.file}`].sha256 },
  quality_gates: GATES,
  selection: {
    protocol: PROTOCOL,
    development_benchmark_generated_at: bench.generated_at,
    development_denominators: denominators(m),
    candidates_within_2_points: near.map((r) => ({ variant: r.variant, cv_known_top3_after_abstention: primary(r), model_file_bytes: size(r) })),
    excluded_because_thresholds_do_not_transfer: notEligible,
    post_processing_transfer_check: bench.post_processing_cross_fitted.map((c) => ({ base: c.base, rows: c.rows.map((x) => ({ post: x.post, unknown_rate_when_the_first_floor_meets_an_unseen_gallery: x.unknown_rate_when_the_first_floor_meets_an_unseen_gallery, thresholds_transfer: x.thresholds_transfer })) })),
    best_by_primary_metric: { variant: best.variant, cv_known_top3_after_abstention: primary(best) },
    selected: variantName(chosen), reason,
    primary: main.evidence,
    secondary: second?.evidence ?? null,
    encoders_compared: ENCODERS.map((e) => e.key),
    note: "In-sample development numbers are optimistic because the thresholds were chosen on the same queries. The cross-validated numbers are the honest development estimate. Neither is the reported result: that comes from the final partition, run once.",
  },
  secondary: second ? { label: "the app's current model and feature, unchanged (no migration of stored vectors)", why: "Frozen at the same moment as the primary configuration so that the app engineer has unbiased final-partition numbers for the path that needs no change to the stored vectors. Its reference cap and thresholds come from the same protocol. It does not decide the gate verdict.", ...second.config } : null,
  final_manifest: { path: rel(finalManifest), sha256: fileSha(finalManifest) },
  dev_manifest: { path: rel(manifestPath("dev")), sha256: fileSha(manifestPath("dev")) },
};
writeJson(FROZEN, frozen);
const show = (label: string, c: FrozenConfig, e: Record<string, unknown>) => console.log(`[freeze] ${label}: ${e.variant}, cap ${c.gallery.references_per_identity_cap}, floor ${c.ranking.floor}, strong ${c.ranking.strong}, margin ${c.ranking.margin}; development cross-validated ${JSON.stringify((e.development_cross_validated as { rates: unknown }).rates)}; caps ${JSON.stringify((e.cap_candidates as { cap: number; cv_known_top3_after_abstention: number }[]).map((c2) => [c2.cap, round(c2.cv_known_top3_after_abstention, 3)]))}`);
show("primary", frozen, main.evidence);
if (second && frozen.secondary) show("secondary", frozen.secondary, second.evidence);
console.log(`[freeze] ${reason}`);
console.log(`[freeze] final manifest sha256 ${frozen.final_manifest.sha256}; frozen at ${frozen.frozen_at}`);
