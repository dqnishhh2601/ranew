// Step 6 — index: embed every prepared photograph (whole frame and cat crop) and cache the vectors on disk.
//   npx tsx eval/reid/06-embed.ts --partition dev                 (colour baseline + every encoder in lib/encoders.ts)
//   npx tsx eval/reid/06-embed.ts --partition dev --encoder <key> (one encoder)
//   npx tsx eval/reid/06-embed.ts --partition final               (colour baseline + the frozen encoder(s) ONLY)
// Each encoder runs in its own child process so that only one model is in memory at a time.
// Output: .data/reid/work/emb/<partition>/<encoder>.json
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { WORK, has, readJson, round, writeJson } from "./lib/common";
import { ENCODERS, encoder } from "./lib/encoders";
import { assertFrozenFor } from "./lib/frozen";
import { manifestPath, partitionArg, type Manifest } from "./lib/manifest";

const partition = partitionArg();
const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const frozen = partition === "final" ? assertFrozenFor(manifestPath("final")) : null;
const allowed = frozen ? [...new Set(["hist", frozen.model.encoder, ...(frozen.secondary ? [frozen.secondary.model.encoder] : [])])] : ["hist", ...ENCODERS.map((e) => e.key)];
const requested = arg("--encoder") ?? "all";
const keys = requested === "all" ? allowed : [requested];
for (const k of keys) if (!allowed.includes(k)) throw new Error(`encoder "${k}" may not be run on the ${partition} partition (allowed: ${allowed.join(", ")})`);

interface EmbEntry { full: Record<string, number[]>; crop: Record<string, number[]>; msFull: number; msCrop: number }

if (keys.length > 1) {
  for (const k of keys) {
    const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1], "--partition", partition, "--encoder", k], { stdio: "inherit" });
    if (r.status !== 0) throw new Error(`embedding with ${k} failed (exit ${r.status})`);
  }
} else {
  const key = keys[0];
  const manifest = readJson<Manifest>(manifestPath(partition));
  const prep = path.join(WORK, "prep", partition);
  const prepIndex = readJson<Record<string, { usedCrop: boolean }>>(path.join(prep, "index.json"));
  const outPath = path.join(WORK, "emb", partition, `${key}.json`);
  const out: Record<string, EmbEntry> = has(outPath) ? readJson(outPath) : {};
  const todo = manifest.items.map((i) => i.key).sort().filter((k) => !out[k]);
  if (todo.length) {
    const rt = await import("./lib/runtime");
    const enc = key === "hist" ? null : await rt.loadEncoder(encoder(key));
    const embed = async (jpeg: Buffer) => (enc ? enc.embed(jpeg) : { hist: await rt.colourHistogram(jpeg) });
    const r5 = (v: Record<string, number[]>) => Object.fromEntries(Object.entries(v).map(([n, x]) => [n, x.map((y) => round(y, 5))]));
    let n = 0;
    for (const k of todo) {
      if (!prepIndex[k]) throw new Error(`${k} has not been prepared — run 05-prepare.ts --partition ${partition}`);
      const full = readFileSync(path.join(prep, `${k}.full.jpg`));
      const t0 = performance.now();
      const f = await embed(full);
      const t1 = performance.now();
      // as in the app: when the detector found no cat, the whole frame is embedded
      const c = prepIndex[k].usedCrop ? await embed(readFileSync(path.join(prep, `${k}.crop.jpg`))) : f;
      out[k] = { full: r5(f), crop: r5(c), msFull: round(t1 - t0, 1), msCrop: round(performance.now() - t1, 1) };
      if (++n % 100 === 0) { writeJson(outPath, out, 0); console.log(`[embed:${partition}:${key}] ${n}/${todo.length}`); }
    }
    writeJson(outPath, out, 0);
    if (enc) await enc.dispose();
  }
  console.log(`[embed:${partition}:${key}] ${Object.keys(out).length} photographs indexed`);
}
