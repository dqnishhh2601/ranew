// Step 7 — latency and memory, one fresh process per encoder and mode so that "cold" and peak RSS are honest.
//   npx tsx eval/reid/07-latency.ts
// Modes:  encoder  = the encoder alone on an already prepared cat crop
//         pipeline = what an Identify request costs the worker: sanitise + detector + crop + encoder
// Output: .data/reid/work/latency.json   (measured on the development machine, CPU only; not on ARM)
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { RAW, ROOT, WORK, has, readJson, round, writeJson } from "./lib/common";
import { ENCODERS, encoder } from "./lib/encoders";
import { manifestPath, type Manifest } from "./lib/manifest";

const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const WARM = 20;
const quantile = (v: number[], q: number) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

if (arg("--child")) {
  const key = arg("--child")!, mode = arg("--mode") as "encoder" | "pipeline";
  // a fixed spread of development photographs (every k-th reference); never the final set
  const refs = readJson<Manifest>(manifestPath("dev")).items.filter((i) => i.role === "reference").map((i) => i.key).sort();
  const picks = Array.from({ length: WARM + 1 }, (_, i) => refs[Math.floor((i * refs.length) / (WARM + 1))]);
  const prep = path.join(WORK, "prep", "dev");
  const inputs = picks.map((k) => (mode === "pipeline" ? readFileSync(path.join(RAW, "images", k)) : readFileSync(existsSync(path.join(prep, `${k}.crop.jpg`)) ? path.join(prep, `${k}.crop.jpg`) : path.join(prep, `${k}.full.jpg`))));
  const tImport0 = performance.now();
  const rt = await import("./lib/runtime");
  const tImport = performance.now() - tImport0;
  const tLoad0 = performance.now();
  const enc = key === "hist" ? null : await rt.loadEncoder(encoder(key));
  const tLoad = performance.now() - tLoad0;
  const run = async (buf: Buffer) => {
    const jpeg = mode === "pipeline" ? await rt.prepare(buf).then((p) => p.crop ?? p.full) : buf;
    return enc ? enc.embed(jpeg) : { hist: await rt.colourHistogram(jpeg) };
  };
  const t0 = performance.now();
  const first = await run(inputs[0]);
  const tFirst = performance.now() - t0;
  const coldStart = process.uptime() * 1000;
  const warm: number[] = [];
  for (const buf of inputs.slice(1)) { const t = performance.now(); await run(buf); warm.push(performance.now() - t); }
  const dim = Object.values(first)[0].length;
  console.log(`RESULT ${JSON.stringify({
    encoder: key, mode, output_dim: dim, runtime_import_ms: round(tImport, 0), model_load_ms: round(tLoad, 0), first_inference_ms: round(tFirst, 0),
    cold_process_start_to_first_result_ms: round(coldStart, 0), warm_median_ms: round(quantile(warm, 0.5), 0), warm_p90_ms: round(quantile(warm, 0.9), 0), warm_samples: warm.length,
    peak_rss_mb: round(process.resourceUsage().maxRSS / 1024, 0),
  })}`);
  process.exit(0);
}

const pkg = (name: string) => readJson<{ version: string; optionalDependencies?: Record<string, string> }>(path.join(ROOT, "node_modules", name, "package.json"));
const outPath = path.join(WORK, "latency.json");
const results: unknown[] = [];
const only = arg("--encoder");
for (const key of ["hist", ...ENCODERS.map((e) => e.key)].filter((k) => !only || k === only)) {
  for (const mode of ["encoder", "pipeline"]) {
    const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1], "--child", key, "--mode", mode], { encoding: "utf8", maxBuffer: 1 << 26 });
    const line = (r.stdout ?? "").split("\n").find((l) => l.startsWith("RESULT "));
    if (!line) { console.error(`[latency] ${key} ${mode} failed:\n${(r.stderr ?? "").slice(-600)}`); continue; }
    results.push(JSON.parse(line.slice(7)));
    console.log(`[latency] ${line.slice(7)}`);
  }
}
const ortBin = path.join(ROOT, "node_modules", "onnxruntime-node", "bin", "napi-v6");
const previous = has(outPath) && only ? readJson<{ results: { encoder: string }[] }>(outPath).results.filter((r) => r.encoder !== only) : [];
writeJson(outPath, {
  measured_at: new Date().toISOString(),
  machine: { cpu: os.cpus()[0].model.trim(), logical_cores: os.cpus().length, total_ram_gb: round(os.totalmem() / 2 ** 30, 1), free_ram_gb_at_end: round(os.freemem() / 2 ** 30, 1), platform: `${process.platform}-${process.arch}`, node: process.version, gpu: "none used" },
  versions: { "@huggingface/transformers": pkg("@huggingface/transformers").version, "onnxruntime-node": pkg("onnxruntime-node").version, sharp: pkg("sharp").version },
  linux_arm64: {
    onnxruntime_node_binary_in_package: existsSync(path.join(ortBin, "linux", "arm64")),
    sharp_optional_dependency_listed: Object.keys(pkg("sharp").optionalDependencies ?? {}).filter((d) => d.includes("linux-arm64") || d.includes("linuxmusl-arm64")),
    note: "Package metadata only. Nothing was executed on ARM hardware; ARM64 latency and memory are unmeasured.",
  },
  note: "The machine was shared with other heavy programs while this ran, so absolute times are pessimistic and noisy; compare encoders with each other rather than reading the numbers as a service-level figure.",
  results: [...previous, ...results],
});
