// B1 — bounded image-quality measurements for every manifest photograph of a pool (no learned model).
//   npx tsx eval/reid/v2/b1-quality.ts --partition dev|final|holdout
// Output: .data/reid/work/v2/quality/<pool>.json
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { readJson, round, writeJson } from "../lib/common";
import { manifestPath, type Manifest } from "../lib/manifest";
import { measureQuality, type Grey } from "./integration/quality";
import { poolArg } from "./lib/lock";
import { HOLDOUT_MANIFEST, V2WORK } from "./lib/paths";
import { appInput, prepDir } from "./lib/views";

const pool = poolArg();
const manifest = readJson<Manifest>(pool === "holdout" ? HOLDOUT_MANIFEST : manifestPath(pool));
const prep = readJson<Record<string, { usedCrop: boolean; cats: number; people: number; width: number; height: number }>>(path.join(prepDir(pool), "index.json"));
const grey = async (jpeg: Buffer): Promise<Grey> => { const { data, info } = await sharp(jpeg).greyscale().resize(256, 256, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height }; };
const out: Record<string, unknown> = {};
for (const it of manifest.items) {
  const p = prep[it.key];
  if (!p) continue; // holdout: only the photographs the frozen protocol can use are prepared (h10-prepare.ts)
  const crop = appInput(pool, it.key, p.usedCrop);
  const frame = readFileSync(path.join(prepDir(pool), `${it.key}.full.jpg`));
  const cm = await sharp(crop).metadata();
  const m = measureQuality(await grey(crop), await grey(frame), { width: cm.width!, height: cm.height! }, { width: p.width, height: p.height });
  out[it.key] = { cats: p.cats, people: p.people, usedCrop: p.usedCrop, cropW: cm.width, cropH: cm.height, ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round(v as number, 4)])) };
}
writeJson(path.join(V2WORK, "quality", `${pool}.json`), out, 0);
console.log(`[quality:${pool}] ${Object.keys(out).length} photographs measured`);
