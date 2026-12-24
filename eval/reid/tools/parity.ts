// Parity check: the evaluation's DINOv2 loader (lib/runtime.ts loadEncoder) must give the same vectors as the app's
// own worker.embedImage(), and the cached development embeddings must match both.
//   npx tsx eval/reid/tools/parity.ts
import { readFileSync } from "node:fs";
import path from "node:path";
import { WORK, dot, readJson, writeJson } from "../lib/common";
import { encoder } from "../lib/encoders";
import { manifestPath, type Manifest } from "../lib/manifest";
import { loadEmb } from "../lib/metrics";

const m = readJson<Manifest>(manifestPath("dev"));
const prep = path.join(WORK, "prep", "dev");
const index = readJson<Record<string, { usedCrop: boolean }>>(path.join(prep, "index.json"));
const keys = m.items.map((i) => i.key).sort().filter((_, i) => i % 68 === 0).slice(0, 12);
const rt = await import("../lib/runtime");
const enc = await rt.loadEncoder(encoder("dinov2-small.fp32"));
const cached = loadEmb("dev", "dinov2-small.fp32");
let minLoader = 1, minCache = 1, minMean = 1;
for (const k of keys) {
  const jpeg = readFileSync(path.join(prep, `${k}.${index[k].usedCrop ? "crop" : "full"}.jpg`));
  const app = (await rt.worker.embedImage(jpeg)).vector;
  const appMean = (await rt.worker.embedImage(jpeg, "mean")).vector;
  const mine = await enc.embed(jpeg);
  minLoader = Math.min(minLoader, dot(app, mine.cls));
  minMean = Math.min(minMean, dot(appMean, mine.mean));
  minCache = Math.min(minCache, dot(app, cached[k].crop.cls));
}
const out = { photographs: keys.length, min_cosine_app_embedImage_vs_eval_loader_cls: +minLoader.toFixed(6), min_cosine_app_embedImage_vs_eval_loader_mean: +minMean.toFixed(6), min_cosine_app_embedImage_vs_cached_development_vectors: +minCache.toFixed(6) };
console.log(JSON.stringify(out));
writeJson(path.join(WORK, "parity.encoder.json"), out);
if (Math.min(minLoader, minCache, minMean) < 0.9999) process.exit(1);
process.exit(0);
