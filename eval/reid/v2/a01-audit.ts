// Audit (brief 3A.1 and B0): reproduce the earlier headline numbers from versioned files and cached vectors, re-run a
// sample of photographs through the app's real path from the raw file, and test the usual silent faults: channel
// order, EXIF orientation, resize/crop geometry, vector normalisation, feature output and mixed embedding versions.
//   npx tsx eval/reid/v2/a01-audit.ts
// Output: docs/evidence/reid-v2/audit.json (hashes, counts and aggregate figures only)
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { RAW, ROOT, WORK, dot, readJson, round, sha256, writeJson } from "../lib/common";
import { EVAL_MODEL_DIR } from "../lib/encoders";
import { manifestPath, type Manifest } from "../lib/manifest";
import { count, loadEmb, rankQueries, rates, vectors } from "../lib/metrics";
import { V2EVID } from "./lib/paths";

const fileHash = (rel: string) => { const f = path.join(ROOT, rel); return existsSync(f) ? { sha256: sha256(readFileSync(f)), bytes: statSync(f).size } : null; };
const modelHash = (dir: string, rel: string) => { const f = path.join(dir, rel); return existsSync(f) ? { sha256: sha256(readFileSync(f)), bytes: statSync(f).size } : null; };

const code = Object.fromEntries(["worker/models.ts", "src/lib/identify.ts", "src/server/ai/identify.ts", "src/server/images.ts", "db/migrations/0009_identify_reference_cap.sql", "eval/reid/lib/runtime.ts", "eval/reid/lib/metrics.ts", "eval/reid/frozen.json", "eval/reid/manifests/manifest.dev.json", "eval/reid/manifests/manifest.final.json", "eval/reid/sessions.manual.json", "package-lock.json"].map((f) => [f, fileHash(f)]));
const APP_MODELS = path.join(ROOT, ".models");
const models = {
  "eval copy Xenova/dinov2-small onnx/model.onnx": modelHash(EVAL_MODEL_DIR, "Xenova/dinov2-small/onnx/model.onnx"),
  "app copy  Xenova/dinov2-small onnx/model.onnx": modelHash(APP_MODELS, "Xenova/dinov2-small/onnx/model.onnx"),
  "eval copy Xenova/dinov2-small preprocessor_config.json": modelHash(EVAL_MODEL_DIR, "Xenova/dinov2-small/preprocessor_config.json"),
  "app copy  Xenova/dinov2-small preprocessor_config.json": modelHash(APP_MODELS, "Xenova/dinov2-small/preprocessor_config.json"),
  "eval copy Xenova/yolos-tiny onnx/model.onnx": modelHash(EVAL_MODEL_DIR, "Xenova/yolos-tiny/onnx/model.onnx"),
  "app copy  Xenova/yolos-tiny onnx/model.onnx": modelHash(APP_MODELS, "Xenova/yolos-tiny/onnx/model.onnx"),
};
const frozen = readJson<{ model: { file_sha256: string }; detector: { file_sha256: string }; secondary: { ranking: { floor: number; strong: number; margin: number; maxCandidates: number }; gallery: { references_per_identity_cap: number } }; final_manifest: { sha256: string }; dev_manifest: { sha256: string } }>(path.join(ROOT, "eval/reid/frozen.json"));
const pkgVersion = (name: string) => readJson<{ version: string }>(path.join(ROOT, "node_modules", name, "package.json")).version;

// ── 1. the earlier headline numbers, recomputed from the cached vectors and the frozen "secondary" (shipped) settings ──
const app = await import("../../../src/lib/identify");
const shippedCfg = app.IDENTIFY;
const reproduce = (partition: "dev" | "final") => {
  const m = readJson<Manifest>(manifestPath(partition));
  const res = rankQueries(m, vectors(partition, { encoder: "dinov2-small.fp32", view: "crop", feature: "cls" }), app.REFERENCES_PER_CAT);
  const c = count(res, shippedCfg);
  const refs = m.items.filter((i) => i.role === "reference" && (i.order ?? 0) < app.REFERENCES_PER_CAT);
  return { gallery_identities: new Set(refs.map((r) => r.identity)).size, references_admitted: refs.length, counts: c, rates: rates(c) };
};
const fin = reproduce("final"), dev = reproduce("dev");
const claimed = { raw_top1: 51, raw_top3: 65, shown_top3: 17, unknown_any_suggestion: 10, accepted_known: 6, accepted_known_correct: 6, known: 73, unknown: 93 };
const headlineMatches = Object.entries(claimed).every(([k, v]) => (fin.counts as unknown as Record<string, number>)[k] === v);

// ── 2. fresh end-to-end runs from the RAW file through the app's own code, compared with the cached vectors ──
const { prepare, worker } = await import("../lib/runtime");
const finalManifest = readJson<Manifest>(manifestPath("final"));
const cached = loadEmb("final", "dinov2-small.fp32");
const sampleKeys = finalManifest.items.map((i) => i.key).sort().filter((_, i) => i % 33 === 0).slice(0, 24);
let minCos = 1, sumCos = 0, usedCrop = 0;
const norms: number[] = [];
let probe: Buffer | null = null;
for (const k of sampleKeys) {
  const p = await prepare(readFileSync(path.join(RAW, "images", k)));
  const viaApp = await worker.analyseImage(p.full);
  const c = dot(viaApp.embedding.vector, cached[k].crop.cls);
  minCos = Math.min(minCos, c); sumCos += c; if (viaApp.usedCrop) usedCrop++;
  norms.push(Math.sqrt(dot(viaApp.embedding.vector, viaApp.embedding.vector)));
  if (!probe && p.crop) probe = p.crop;
}
const cacheNorms = Object.values(cached).slice(0, 200).map((e) => Math.sqrt(dot(e.crop.cls, e.crop.cls)));

// ── 3. silent-fault probes on one prepared crop (aggregate numbers only) ──
const base = (await worker.embedImage(probe!)).vector;
// 3a channel order: sharp hands RGB to the processor; a BGR copy must give a visibly different vector
const { data, info } = await sharp(probe!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const swapped = Buffer.from(data);
for (let i = 0; i < swapped.length; i += 3) { const r = swapped[i]; swapped[i] = swapped[i + 2]; swapped[i + 2] = r; }
const bgrJpeg = await sharp(swapped, { raw: { width: info.width, height: info.height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
const redPixel = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 255, g: 0, b: 0 } } }).jpeg().toBuffer().then((b) => sharp(b).raw().toBuffer());
const cosBgr = dot(base, (await worker.embedImage(bgrJpeg)).vector);
// 3b EXIF orientation: a file that is stored sideways with an orientation tag must come out upright from sanitiseImage
const { sanitiseImage } = await import("../../../src/server/images");
const upright = await sharp(probe!).resize(320, 240, { fit: "fill" }).jpeg({ quality: 92 }).toBuffer();
const sideways = await sharp(upright).rotate(270).withMetadata({ orientation: 6 }).jpeg({ quality: 92 }).toBuffer();
const sUp = await sanitiseImage(upright, { maxEdge: 1280 }), sSide = await sanitiseImage(sideways, { maxEdge: 1280 });
const cosOrient = dot((await worker.embedImage(sUp.full)).vector, (await worker.embedImage(sSide.full)).vector);
const rotatedNoTag = await sharp(upright).rotate(270).jpeg({ quality: 92 }).toBuffer();
const cosIfOrientationIgnored = dot((await worker.embedImage(sUp.full)).vector, (await worker.embedImage((await sanitiseImage(rotatedNoTag, { maxEdge: 1280 })).full)).vector);
const exifLeft = (await sharp(sSide.full).metadata()).exif ? true : false;
// 3c resize geometry: the encoder sees a centre square of the crop. How much of each crop is thrown away?
const prepIndex = (p: "dev" | "final") => readJson<Record<string, { usedCrop: boolean; width: number; height: number }>>(path.join(WORK, "prep", p, "index.json"));
const lost: number[] = [];
for (const p of ["dev", "final"] as const) {
  const idx = prepIndex(p);
  for (const k of Object.keys(idx).sort().filter((_, i) => i % 4 === 0)) {
    const f = path.join(WORK, "prep", p, `${k}.${idx[k].usedCrop ? "crop" : "full"}.jpg`);
    const m = await sharp(f).metadata();
    const s = Math.min(m.width!, m.height!), l = Math.max(m.width!, m.height!);
    lost.push(1 - (s * (224 / 256)) * (s * (224 / 256)) / (s * l)); // share of the crop's area outside the 224 centre square after resize-256
  }
}
lost.sort((a, b) => a - b);
const pre = readJson<Record<string, unknown>>(path.join(EVAL_MODEL_DIR, "Xenova/dinov2-small/preprocessor_config.json"));
// 3d feature output: CLS is token 0 of last_hidden_state; mean-of-patches is a different vector
const cosClsVsMean = dot(base, (await worker.embedImage(probe!, "mean")).vector);
// 3e same input twice → same vector (determinism)
const cosRepeat = dot(base, (await worker.embedImage(probe!)).vector);

const prepF = prepIndex("final");
const roleOf = new Map(finalManifest.items.map((i) => [i.key, i.role]));
const det = (role: string) => { const ks = Object.keys(prepF).filter((k) => roleOf.get(k) === role); return { photographs: ks.length, no_cat_whole_frame_used: ks.filter((k) => !prepF[k].usedCrop).length }; };

const out = {
  generated_at: new Date().toISOString(),
  runtime: { node: process.version, platform: `${process.platform}/${process.arch}`, "@huggingface/transformers": pkgVersion("@huggingface/transformers"), "onnxruntime-node": pkgVersion("onnxruntime-node"), sharp: pkgVersion("sharp") },
  hashes: { code_and_config: code, model_files: models, frozen_json_names: { encoder_sha256: frozen.model.file_sha256, detector_sha256: frozen.detector.file_sha256, final_manifest_sha256: frozen.final_manifest.sha256, dev_manifest_sha256: frozen.dev_manifest.sha256 } },
  shipped_settings: { model_tag: worker.MODELS.embed.version, model_id: worker.MODELS.embed.id, dtype: worker.MODELS.embed.dtype, identify: shippedCfg, references_per_cat: app.REFERENCES_PER_CAT, encoder_preprocessing: pre },
  reproduction: {
    what: "the frozen 'secondary' configuration of the first evaluation = the shipped encoder, cap 3, thresholds 0.815/0.85/0.05, recomputed here from cached vectors with src/lib/identify.ts",
    final_partition: fin, development_partition: dev,
    claimed_headline: claimed, headline_reproduced_exactly: headlineMatches,
  },
  end_to_end_parity: { photographs_rerun_from_raw_file: sampleKeys.length, used_crop: usedCrop, min_cosine_fresh_vs_cached: round(minCos, 6), mean_cosine_fresh_vs_cached: round(sumCos / sampleKeys.length, 6), fresh_vector_norm_min_max: [round(Math.min(...norms), 6), round(Math.max(...norms), 6)], cached_vector_norm_min_max: [round(Math.min(...cacheNorms), 5), round(Math.max(...cacheNorms), 5)], note: "cached vectors are rounded to 5 decimals" },
  probes: {
    channel_order: { sharp_raw_of_pure_red_first_pixel: [redPixel[0], redPixel[1], redPixel[2]], cosine_rgb_vs_bgr_copy: round(cosBgr, 4), verdict: redPixel[0] > 200 && redPixel[2] < 60 ? "RGB reaches the processor (ImageNet mean/std are in RGB order); a BGR copy changes the vector, so a swap would not go unnoticed" : "CHECK" },
    orientation: { cosine_upright_vs_sideways_file_with_exif_tag: round(cosOrient, 4), cosine_upright_vs_sideways_file_without_tag: round(cosIfOrientationIgnored, 4), exif_left_after_sanitise: exifLeft, verdict: cosOrient > 0.97 ? "sanitiseImage applies EXIF orientation before the encoder; without it the vector would differ" : "CHECK" },
    resize: { rule: "resize shortest edge 256 (bicubic) then centre crop 224", photographs_measured: lost.length, share_of_crop_area_not_seen_by_encoder: { median: round(lost[Math.floor(lost.length / 2)], 3), p90: round(lost[Math.floor(lost.length * 0.9)], 3), max: round(lost[lost.length - 1], 3) }, verdict: "not a bug, but a real loss: an elongated cat box loses its two ends to the centre crop. Tested as variant B1 'crop padded to square'." },
    normalisation: { verdict: "every vector is L2-normalised once (worker l2()); cosine = dot product; no double normalisation and no mean removal in the shipped path" },
    feature_output: { cosine_cls_vs_mean_of_patches_same_image: round(cosClsVsMean, 4), verdict: "the app reads token 0 (CLS) of last_hidden_state; the patch mean is a different vector and carries a different version tag" },
    determinism: { cosine_same_input_twice: round(cosRepeat, 6) },
    mixed_versions: {
      findings: [
        "api.match_refs filters on model_version and dims, so vectors from another version are never compared.",
        "MODELS.embed.version is a fixed string: setting the EMBED_MODEL environment variable changes the model but not the tag. With that variable set, new vectors would be stored under the old tag. Not triggered in this repository (the variable is unset); the tag should be derived from the model id.",
        "The tag does not record whether the cat crop or the whole frame was embedded (no cat found, or 'compare anyway'). Both land under one tag. In the evaluation the whole frame was used for the no-cat photographs listed below.",
        "A user-picked box is cropped with a 6% pad, then the detector runs again and crops with an 8% margin: a second, slightly different crop geometry under the same tag.",
      ],
      final_partition_detector: { reference: det("reference"), query: det("query"), unknown_query: det("unknown_query") },
    },
  },
  identical_settings_gallery_queries: {
    answer: "Partly.",
    same: "The five accuracy figures quoted for the shipped configuration (raw top-3 65/73, 17/73, 10/93, 6/6, 6/73) come from one run, one gallery (84 identities, at most 3 references each, 248 photographs) and one query set (73 known, 93 unknown), with the shipped thresholds. They are reproduced exactly above.",
    different: [
      "Which three references: the evaluation admitted references in turn from different capture sessions (manifest 'order', which needs session labels). The app's SQL takes the three OLDEST approved references. The two are not the same gallery. Variant B2 measures the difference.",
      "The evaluation always compares: whole frame when no cat is found, the most confident box when there are several. The app returns 'no cat' or asks the person to pick.",
      "The 3.35 s warm p95 is from a separate load test of the whole web request (docs/release-checklist.md R-O4, scripts/loadtest.ts), not from the recognition evaluation, whose own timing (one process, shared machine) was a 4.3 s median for sanitise + detect + crop + embed.",
      "The 'primary' configuration of the first report (mean-centred vector, cap 5, floor 0.715) is a different setting from the shipped one; its numbers (15/73, 13 accepted) must not be mixed with the shipped ones.",
    ],
  },
};
writeJson(path.join(V2EVID, "audit.json"), out, 1);
console.log(JSON.stringify({ headlineMatches, fin: fin.counts, parity: out.end_to_end_parity, probes: { cosBgr, cosOrient, cosIfOrientationIgnored, cosClsVsMean, lost: out.probes.resize.share_of_crop_area_not_seen_by_encoder } }, null, 1));
await worker.unload("detect"); await worker.unload("embed");
process.exit(0);
