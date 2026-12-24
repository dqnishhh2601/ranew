// Smoke test: load encoders and embed a few prepared development photographs (two of one cat, one of another).
//   npx tsx eval/reid/tools/smoke.ts [encoder-key ...]
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { WORK, dot } from "../lib/common";
import { ENCODERS, encoder } from "../lib/encoders";

const dir = path.join(WORK, "prep", "dev");
const ids = readdirSync(dir).filter((d) => /^\d+$/.test(d)).slice(0, 2);
const of = (id: string, n: number) => readdirSync(path.join(dir, id)).filter((f) => f.endsWith(".full.jpg")).slice(0, n).map((f) => readFileSync(path.join(dir, id, f)));
const files = [...of(ids[0], 2), ...of(ids[1], 1)];
const rt = await import("../lib/runtime");
for (const key of process.argv.slice(2).length ? process.argv.slice(2) : ENCODERS.map((e) => e.key)) {
  try {
    const enc = await rt.loadEncoder(encoder(key));
    const [a, b, c] = [await enc.embed(files[0]), await enc.embed(files[1]), await enc.embed(files[2])];
    const top = (x: number[]) => x.map((y, i) => [y, i]).sort((p, q) => q[0] - p[0]).slice(0, 3).map(([y, i]) => `${i}:${y.toFixed(3)}`).join(" ");
    console.log(`${key}: ${Object.entries(a).map(([n, v]) => `${n}[${v.length}] same cat ${dot(v, b[n]).toFixed(3)}, other cat ${dot(v, c[n]).toFixed(3)}; largest components ${top(v)} | ${top(c[n])}`).join("\n   ")}`);
    await enc.dispose();
  } catch (e) {
    console.log(`${key}: FAILED — ${(e as Error).message.split("\n")[0]}`);
  }
}
