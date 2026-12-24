// Development-only diagnostic: where do known and unknown queries score, and against which kind of gallery identity?
//   npx tsx eval/reid/tools/dev-scores.ts [encoder] [view] [feature] [cap]
import { readJson } from "../lib/common";
import { manifestPath, type Manifest } from "../lib/manifest";
import { rankQueries, vectors } from "../lib/metrics";

const [encoder = "dinov2-small.fp32", view = "crop", feature = "cls", cap = "5"] = process.argv.slice(2);
const m = readJson<Manifest>(manifestPath("dev"));
const kind = new Map(m.identities.map((i) => [i.id, i.kind]));
const res = rankQueries(m, vectors("dev", { encoder, view: view as "crop" | "full", feature }), +cap);
const q = (v: number[], p: number) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(3) : "n/a"; };
const line = (name: string, v: number[]) => console.log(`${name.padEnd(46)} n=${String(v.length).padStart(3)}  p10 ${q(v, 0.1)}  p25 ${q(v, 0.25)}  p50 ${q(v, 0.5)}  p75 ${q(v, 0.75)}  p90 ${q(v, 0.9)}`);
const shelter = (id: string) => id < "0286";
const known = res.filter((r) => r.known), unknown = res.filter((r) => !r.known);
line("known, correct top-1: score", known.filter((r) => r.ranked[0].identity === r.identity).map((r) => r.ranked[0].score));
line("known, wrong top-1: score", known.filter((r) => r.ranked[0].identity !== r.identity).map((r) => r.ranked[0].score));
line("known, correct top-1: lead over 2nd", known.filter((r) => r.ranked[0].identity === r.identity).map((r) => r.ranked[0].score - r.ranked[1].score));
line("known, wrong top-1: lead over 2nd", known.filter((r) => r.ranked[0].identity !== r.identity).map((r) => r.ranked[0].score - r.ranked[1].score));
line("unknown (all): top score", unknown.map((r) => r.ranked[0].score));
line("unknown (all): lead over 2nd", unknown.map((r) => r.ranked[0].score - r.ranked[1].score));
line("unknown shelter-range id (<0286): top score", unknown.filter((r) => shelter(r.identity)).map((r) => r.ranked[0].score));
line("unknown pet-range id (>=0286): top score", unknown.filter((r) => !shelter(r.identity)).map((r) => r.ranked[0].score));
const tally = (rs: typeof res) => { const t: Record<string, number> = {}; for (const r of rs) { const k = `${kind.get(r.ranked[0].identity)} ${shelter(r.ranked[0].identity) ? "shelter-range" : "pet-range"}`; t[k] = (t[k] ?? 0) + 1; } return JSON.stringify(t); };
console.log("unknown shelter-range → top-1 goes to:", tally(unknown.filter((r) => shelter(r.identity))));
console.log("unknown pet-range     → top-1 goes to:", tally(unknown.filter((r) => !shelter(r.identity))));
console.log("gallery:", JSON.stringify(m.identities.filter((i) => i.kind !== "unknown").reduce((t: Record<string, number>, i) => { const k = `${i.kind} ${shelter(i.id) ? "shelter-range" : "pet-range"}`; t[k] = (t[k] ?? 0) + 1; return t; }, {})));
