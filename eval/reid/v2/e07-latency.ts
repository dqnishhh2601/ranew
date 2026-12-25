// CPU latency, model size and peak memory per encoder, plus the cost of the finalist's extra steps.
//   npx tsx eval/reid/v2/e07-latency.ts                 → docs/evidence/reid-v2/latency.json
//   npx tsx eval/reid/v2/e07-latency.ts --one <encoder> → one encoder in this process, JSON on the last line (used by the parent)
// Each encoder runs in its own process so that its peak resident memory is its own. 12 development cat crops, 4 passes;
// the first pass is a warm-up and is left out. The machine is a shared laptop that other builds keep busy, so the
// numbers are noisy: medians are reported, with the spread, and the ratios between encoders matter more than the values.
import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { DATA, readJson, round, writeJson } from "../lib/common";
import { manifestPath, type Manifest } from "../lib/manifest";
import { ENCODERS2, encoder2 } from "./lib/encoders2";
import { V2, V2EVID } from "./lib/paths";
import { appInput, prepDir } from "./lib/views";

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
const sample = () => {
  const m = readJson<Manifest>(manifestPath("dev"));
  const prep = readJson<Record<string, { usedCrop: boolean }>>(path.join(prepDir("dev"), "index.json"));
  return m.items.filter((i) => i.role === "query").slice(0, 12).map((i) => appInput("dev", i.key, prep[i.key].usedCrop));
};
const one = process.argv.indexOf("--one");
if (one >= 0) {
  const spec = encoder2(process.argv[one + 1]);
  const { loadEncoder2 } = await import("./lib/embed");
  const before = process.memoryUsage().rss;
  const t0 = performance.now();
  const enc = await loadEncoder2(spec);
  const loadMs = performance.now() - t0;
  const crops = sample();
  const ms: number[] = [];
  for (let pass = 0; pass < 4; pass++) for (const c of crops) { const t = performance.now(); await enc.embed(c); if (pass) ms.push(performance.now() - t); }
  console.log(JSON.stringify({ encoder: spec.key, load_ms: round(loadMs, 0), embed_ms_median: round(median(ms), 1), embed_ms_p10: round(pct(ms, 0.1), 1), embed_ms_p90: round(pct(ms, 0.9), 1), timings: ms.length,
    rss_before_load_mib: round(before / 2 ** 20, 0), peak_rss_mib: round(process.resourceUsage().maxRSS / 1024, 0) }));
  process.exit(0);
}

const files = readJson<Record<string, { bytes: number; licence: string }>>(path.join(V2EVID, "model-files.json"));
const rows = [];
for (const spec of ENCODERS2) {
  const r = spawnSync(process.execPath, ["--import", "tsx", path.join(V2, "e07-latency.ts"), "--one", spec.key], { encoding: "utf8", timeout: 900_000 });
  const last = (r.stdout ?? "").trim().split("\n").pop() ?? "";
  let parsed: Record<string, unknown> = { encoder: spec.key, failed: (r.stderr ?? "").slice(-300) || "no output" };
  try { parsed = JSON.parse(last); } catch { /* keep the failure note */ }
  const f = files[`${spec.repo}/${spec.file}`];
  rows.push({ ...parsed, file: `${spec.repo}/${spec.file}`, model_mib: f ? round(f.bytes / 2 ** 20, 1) : null, licence: spec.licence, dims: spec.dims });
  console.log(JSON.stringify(rows[rows.length - 1]));
}

// the finalist's extra steps, in this process (pure TypeScript from integration/)
const { applyHead, parseHead } = await import("./integration/head");
const { measureQuality } = await import("./integration/quality");
const { decide } = await import("./integration/decision");
const { IDENTIFY_V2, QUALITY_LIMITS } = await import("./integration/constants");
const headPath = path.join(V2, "integration", "head-v2.json");
const head = parseHead(JSON.parse(readFileSync(headPath, "utf8")));
const v = Array.from({ length: head.dims }, (_, i) => Math.sin(i + 1) / Math.sqrt(head.dims / 2));
const time = (fn: () => unknown, n: number) => { const ms: number[] = []; for (let r = 0; r < 7; r++) { const t = performance.now(); for (let i = 0; i < n; i++) fn(); ms.push((performance.now() - t) / n); } return round(median(ms), 4); };
const crops = sample();
const grey = async (jpeg: Buffer) => { const { data, info } = await sharp(jpeg).greyscale().resize(256, 256, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height }; };
const qms: number[] = [];
for (let pass = 0; pass < 3; pass++) for (const c of crops) { const t = performance.now(); const g = await grey(c); measureQuality(g, g, { width: 600, height: 600 }, { width: 1280, height: 960 }); qms.push(performance.now() - t); }
const matches = Array.from({ length: 300 }, (_, i) => ({ catId: `cat${i % 100}`, photoId: `p${i}`, similarity: 0.3 + ((i * 37) % 100) / 250 }));
const g0 = await grey(crops[0]);
const extra = {
  head_apply_ms: time(() => applyHead(head, v), 200), head_file_kib: round(statSync(headPath).size / 1024, 0),
  quality_ms_median_including_two_greyscale_resizes: round(median(qms), 1),
  decision_ms_for_300_reference_rows: time(() => decide({ matches, catsFound: 1, quality: measureQuality(g0, g0, { width: 600, height: 600 }, { width: 1280, height: 960 }) }, IDENTIFY_V2, QUALITY_LIMITS), 50),
};
console.log(JSON.stringify(extra));
writeJson(path.join(V2EVID, "latency.json"), {
  measured_at: new Date().toISOString(), machine: "shared Windows laptop, Intel i7-1255U (10 cores), other sessions' builds running throughout; onnxruntime-node CPU provider through @huggingface/transformers",
  how: "one process per encoder; 12 development cat crops × 3 timed passes after one warm-up pass; medians; peak_rss_mib is process.resourceUsage().maxRSS of that process (Node, sharp, onnxruntime and the model together)",
  encoders: rows, finalist_extra_steps: extra, data_dir: path.relative(process.cwd(), DATA).replace(/\\/g, "/"),
  note: "absolute times are inflated by the load on this machine and are not the app's production latency; the app's own p95 comes from scripts/loadtest.ts",
});
