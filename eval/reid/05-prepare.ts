// Step 5 — per photograph: the app's sanitise step, the app's detector, the app's crop.
//   npx tsx eval/reid/05-prepare.ts --partition dev
//   npx tsx eval/reid/05-prepare.ts --partition final      (refused until frozen.json exists and matches the manifest)
// Output: .data/reid/work/prep/<partition>/…{.full.jpg,.crop.jpg} and index.json (detector outcome and timings)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { RAW, WORK, dot, ensure, has, readJson, round, writeJson } from "./lib/common";
import { assertFrozenFor } from "./lib/frozen";
import { manifestPath, partitionArg, type Manifest } from "./lib/manifest";
import { prepare, worker } from "./lib/runtime";

const partition = partitionArg();
if (partition === "final") assertFrozenFor(manifestPath("final"));
const manifest = readJson<Manifest>(manifestPath(partition));
const dir = path.join(WORK, "prep", partition);
const indexPath = path.join(dir, "index.json");
interface PrepEntry { cats: number; people: number; usedCrop: boolean; width: number; height: number; msSanitise: number; msDetect: number }
const index: Record<string, PrepEntry> = has(indexPath) ? readJson(indexPath) : {};

const items = [...manifest.items].sort((a, b) => a.key.localeCompare(b.key));
let done = 0, parityChecked = 0, parityMin = 1;
for (const it of items) {
  const base = path.join(dir, it.key);
  if (!index[it.key]) {
    const p = await prepare(readFileSync(path.join(RAW, "images", it.key)));
    ensure(path.dirname(base));
    writeFileSync(`${base}.full.jpg`, p.full);
    if (p.crop) writeFileSync(`${base}.crop.jpg`, p.crop);
    index[it.key] = { cats: p.cats, people: p.people, usedCrop: !!p.crop, width: p.width, height: p.height, msSanitise: round(p.msSanitise, 1), msDetect: round(p.msDetect, 1) };
    // parity with the app: analyseImage() must give the same vector as embedding this crop (first few photographs only)
    if (parityChecked < 6) {
      const viaApp = (await worker.analyseImage(p.full)).embedding.vector;
      const viaEval = (await worker.embedImage(p.crop ?? p.full)).vector;
      parityMin = Math.min(parityMin, dot(viaApp, viaEval));
      parityChecked++;
    }
    if (done % 25 === 0) writeJson(indexPath, index, 0);
  }
  if (++done % 50 === 0) console.log(`[prepare:${partition}] ${done}/${items.length}`);
}
writeJson(indexPath, index, 0);
if (parityChecked) {
  console.log(`[prepare:${partition}] parity with worker.analyseImage on ${parityChecked} photographs: minimum cosine ${parityMin.toFixed(6)}`);
  writeJson(path.join(dir, "parity.json"), { photographs: parityChecked, min_cosine_between_app_path_and_eval_path: round(parityMin, 6) });
  if (parityMin < 0.9999) throw new Error("evaluation crop path no longer matches worker.analyseImage — update lib/runtime.ts");
}
const all = Object.values(index);
console.log(`[prepare:${partition}] ${all.length} photographs; no cat found in ${all.filter((e) => e.cats === 0).length}; more than one cat in ${all.filter((e) => e.cats > 1).length}; a person flagged in ${all.filter((e) => e.people > 0).length}`);
await worker.unload("detect");
await worker.unload("embed");
