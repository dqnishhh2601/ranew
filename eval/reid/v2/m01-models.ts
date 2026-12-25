// Fetch the second-round encoder weights into .data/reid/models (git-ignored) from their public Hugging Face
// repositories (no account or token) and record size and SHA-256.
//   npx tsx eval/reid/v2/m01-models.ts
import { createWriteStream, readFileSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ensure, has, sha256, writeJson } from "../lib/common";
import { EVAL_MODEL_DIR } from "../lib/encoders";
import { ENCODERS2 } from "./lib/encoders2";
import { V2EVID } from "./lib/paths";

const record: Record<string, { bytes: number; mib: number; sha256: string; origin: string; upstream: string; licence: string; licence_source: string }> = {};
for (const m of ENCODERS2) for (const f of [m.file, ...m.extra]) {
  const key = `${m.repo}/${f}`;
  if (record[key]) continue;
  const dest = path.join(EVAL_MODEL_DIR, m.repo, f);
  const url = `https://huggingface.co/${m.repo}/resolve/main/${f}`;
  if (!has(dest)) {
    ensure(path.dirname(dest));
    const res = await fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
    if (!res.ok || !res.body) throw new Error(`${url} answered HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(`${dest}.part`));
    renameSync(`${dest}.part`, dest);
  }
  const bytes = statSync(dest).size;
  record[key] = { bytes, mib: +(bytes / 2 ** 20).toFixed(1), sha256: sha256(readFileSync(dest)), origin: url, upstream: m.upstream, licence: m.licence, licence_source: m.licenceSource };
  console.log(`[models] ${key}  ${record[key].mib} MiB`);
}
writeJson(path.join(V2EVID, "model-files.json"), record, 1);
