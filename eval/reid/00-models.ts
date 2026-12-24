// Step 0 — put the model weights the evaluation needs into .data/reid/models (git-ignored).
//   npx tsx eval/reid/00-models.ts
// Files already in the app's .models folder are copied; anything else is fetched from the public Hugging Face
// repositories listed in lib/encoders.ts (no account or token). Sizes and SHA-256 are recorded for the report.
import { copyFileSync, createWriteStream, readFileSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ROOT, WORK, ensure, has, sha256, writeJson } from "./lib/common";
import { DETECTOR, ENCODERS, EVAL_MODEL_DIR } from "./lib/encoders";

const wanted = new Map<string, { repo: string; file: string }>();
for (const m of [...ENCODERS, DETECTOR]) for (const f of [m.file, ...m.extra]) wanted.set(`${m.repo}/${f}`, { repo: m.repo, file: f });

const record: Record<string, { bytes: number; sha256: string; origin: string }> = {};
for (const [key, { repo, file }] of wanted) {
  const dest = path.join(EVAL_MODEL_DIR, repo, file);
  const appCopy = path.join(ROOT, ".models", repo, file);
  let origin = "already present";
  if (!has(dest)) {
    ensure(path.dirname(dest));
    if (has(appCopy)) { copyFileSync(appCopy, dest); origin = "copied from the app's .models folder"; }
    else {
      const url = `https://huggingface.co/${repo}/resolve/main/${file}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`${url} answered HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(`${dest}.part`));
      renameSync(`${dest}.part`, dest);
      origin = url;
    }
  }
  record[key] = { bytes: statSync(dest).size, sha256: sha256(readFileSync(dest)), origin };
  console.log(`[models] ${key}  ${(record[key].bytes / 2 ** 20).toFixed(1)} MiB  ${origin}`);
}
writeJson(path.join(WORK, "models.json"), record);
