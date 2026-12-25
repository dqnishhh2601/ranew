// Holdout step 10 — the app's sanitise step, detector and crop for every holdout photograph.
//   npx tsx eval/reid/v2/h10-prepare.ts [--shard i/n]     (refused until frozen-v2.json exists: lib/lock.ts)
//   npx tsx eval/reid/v2/h10-prepare.ts --merge           (joins the shard indexes into index.json)
// Then: b1-quality.ts and d01-embed.ts with --partition holdout --subset cap3 (the same photographs).
// Same code path as eval/reid/05-prepare.ts. Output: .data/reid/work/prep/holdout/
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { RAW, WORK, ensure, has, readJson, round, writeJson } from "../lib/common";
import type { Manifest } from "../lib/manifest";
import { prepare, worker } from "../lib/runtime";
import { assertHoldoutOpen } from "./lib/lock";
import { HOLDOUT_MANIFEST } from "./lib/paths";

assertHoldoutOpen();
const manifest = readJson<Manifest>(HOLDOUT_MANIFEST);
const dir = path.join(WORK, "prep", "holdout");
interface PrepEntry { cats: number; people: number; usedCrop: boolean; width: number; height: number; msSanitise: number; msDetect: number }
const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const [shard, shards] = (arg("--shard") ?? "0/1").split("/").map(Number);
// Only the photographs the frozen protocol can use are prepared: every query, and for each gallery cat the references
// a cap of three admits under the two admission orders named in frozen-v2.json (capture-session order; first by file
// name). The other pooled references (up to eight per cat) can never enter a three-reference gallery.
const firstByName = new Map<string, string[]>();
for (const i of manifest.items.filter((x) => x.role === "reference").sort((a, b) => a.key.localeCompare(b.key))) firstByName.set(i.identity, [...(firstByName.get(i.identity) ?? []), i.key]);
const items = manifest.items.filter((i) => i.role !== "reference" || (i.order ?? 0) < 3 || firstByName.get(i.identity)!.indexOf(i.key) < 3).sort((a, b) => a.key.localeCompare(b.key));

if (process.argv.includes("--merge")) {
  const index: Record<string, PrepEntry> = {};
  for (let s = 0; has(path.join(dir, `index.${s}.json`)); s++) Object.assign(index, readJson(path.join(dir, `index.${s}.json`)));
  const missing = items.filter((i) => !index[i.key]);
  if (missing.length) throw new Error(`${missing.length} holdout photographs are not prepared yet`);
  writeJson(path.join(dir, "index.json"), index, 0);
  const all = Object.values(index);
  console.log(`[prepare:holdout] ${all.length} photographs; no cat found in ${all.filter((e) => e.cats === 0).length}; more than one cat in ${all.filter((e) => e.cats > 1).length}`);
} else {
  const indexPath = path.join(dir, `index.${shard}.json`);
  const index: Record<string, PrepEntry> = has(indexPath) ? readJson(indexPath) : {};
  let done = 0;
  for (const [n, it] of items.entries()) {
    if (n % shards !== shard) continue;
    const base = path.join(dir, it.key);
    if (!index[it.key]) {
      const p = await prepare(readFileSync(path.join(RAW, "images", it.key)));
      ensure(path.dirname(base));
      writeFileSync(`${base}.full.jpg`, p.full);
      if (p.crop) writeFileSync(`${base}.crop.jpg`, p.crop);
      index[it.key] = { cats: p.cats, people: p.people, usedCrop: !!p.crop, width: p.width, height: p.height, msSanitise: round(p.msSanitise, 1), msDetect: round(p.msDetect, 1) };
      if (done % 20 === 0) writeJson(indexPath, index, 0);
    }
    if (++done % 50 === 0) console.log(`[prepare:holdout:${shard}/${shards}] ${done}`);
  }
  writeJson(indexPath, index, 0);
  console.log(`[prepare:holdout:${shard}/${shards}] ${Object.keys(index).length} photographs done`);
  await worker.unload("detect");
}
