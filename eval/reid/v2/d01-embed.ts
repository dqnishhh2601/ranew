// Embed one view of every manifest photograph of a pool with one encoder and cache the vectors (and, on request,
// the patch tokens) under .data/reid/work/v2.
//   npx tsx eval/reid/v2/d01-embed.ts --partition dev|final|holdout --encoder <key> --view crop|full|pad|squash|flip|face [--tokens] [--subset cap3]
// "holdout" is refused until frozen-v2.json exists (lib/lock.ts).
import { closeSync, openSync, writeSync } from "node:fs";
import path from "node:path";
import { ensure, has, readJson, round, writeJson } from "../lib/common";
import { manifestPath, type Manifest } from "../lib/manifest";
import { encoder2 } from "./lib/encoders2";
import { poolArg } from "./lib/lock";
import { HOLDOUT_MANIFEST, V2WORK } from "./lib/paths";
import { prepDir, viewInput, type View2 } from "./lib/views";

const pool = poolArg();
const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const key = arg("--encoder")!, view = (arg("--view") ?? "crop") as View2, wantTokens = process.argv.includes("--tokens");
const spec = encoder2(key);
const manifest = readJson<Manifest>(pool === "holdout" ? HOLDOUT_MANIFEST : manifestPath(pool));
const prepIndex = readJson<Record<string, { usedCrop: boolean }>>(path.join(prepDir(pool), "index.json"));
const outPath = path.join(V2WORK, "emb", pool, `${key}.${view}.json`);
const tokPath = path.join(V2WORK, "tok", pool, `${key}.${view}`);
interface Entry { v: Record<string, number[]>; ms: number }
const out: Record<string, Entry | null> = has(outPath) && !wantTokens ? readJson(outPath) : {};
// --subset cap3: queries plus, per identity, the references a cap of three can admit under either admission order
// that the experiments compare (first three by capture-session order, first three by file name). Used for the larger
// encoders, which are slow on this shared laptop; the queries and the two galleries are the same as for every other row.
const subset = arg("--subset");
const firstByName = new Map<string, string[]>();
for (const i of manifest.items.filter((x) => x.role === "reference").sort((a, b) => a.key.localeCompare(b.key))) firstByName.set(i.identity, [...(firstByName.get(i.identity) ?? []), i.key]);
const inSubset = (i: Manifest["items"][number]) => subset !== "cap3" || i.role !== "reference" || (i.order ?? 0) < 3 || firstByName.get(i.identity)!.indexOf(i.key) < 3;
const keys = manifest.items.filter(inSubset).map((i) => i.key).sort();
const todo = keys.filter((k) => out[k] === undefined);
if (todo.length) {
  const { loadEncoder2 } = await import("./lib/embed");
  const enc = await loadEncoder2(spec);
  let fd = -1; const tokKeys: string[] = []; let grid = 0, dim = 0;
  if (wantTokens) { ensure(path.dirname(tokPath)); fd = openSync(`${tokPath}.i8`, "w"); }
  let n = 0;
  for (const k of todo) {
    if (!prepIndex[k]) throw new Error(`${k} has not been prepared`);
    const input = await viewInput(pool, k, prepIndex[k].usedCrop, view);
    if (!input) { out[k] = null; continue; }
    const t0 = performance.now();
    const e = await enc.embed(input, wantTokens);
    const ms = performance.now() - t0;
    out[k] = { v: Object.fromEntries(Object.entries(e.vectors).map(([name, x]) => [name, x.map((y) => round(y, 5))])), ms: round(ms, 1) };
    if (wantTokens && e.tokens) {
      const q = new Int8Array(e.tokens.length);
      for (let i = 0; i < q.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(e.tokens[i] * 127)));
      writeSync(fd, q); tokKeys.push(k); grid = e.grid!; dim = e.dim!;
    }
    if (++n % 100 === 0) { if (!wantTokens) writeJson(outPath, out, 0); console.log(`[embed2:${pool}:${key}:${view}] ${n}/${todo.length}`); }
  }
  writeJson(outPath, out, 0);
  if (wantTokens) { closeSync(fd); writeJson(`${tokPath}.keys.json`, { keys: tokKeys, grid, dim, scale: 127 }, 0); }
  await enc.dispose();
}
const got = Object.values(out).filter(Boolean) as Entry[];
const ms = got.map((e) => e.ms).sort((a, b) => a - b);
console.log(`[embed2:${pool}:${key}:${view}] ${got.length} embedded, ${Object.values(out).length - got.length} without this view; median ${ms[ms.length >> 1]} ms`);
process.exit(0);
