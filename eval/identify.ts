// npm run eval:identify — measures the Identify pipeline on the licensed fixture set in assets/cats.
// Exploratory: 79 photos of 16 named cats + 10 singletons from Wikimedia Commons. Not a field trial.
// Compares a colour-histogram baseline, DINOv2 on the full frame, and the app pipeline (detect → crop → DINOv2).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { IDENTIFY, rankCandidates, type IdentifyConfig, type RefMatch } from "../src/lib/identify";
import { sanitiseImage } from "../src/server/images";

process.env.RANEW_MODELS_DOWNLOAD ??= "0";
const { analyseImage, embedImage, MODELS } = await import("../worker/models");

const ROOT = process.cwd();
const DIR = path.join(ROOT, "assets", "cats");
interface Item { file: string; group: "known" | "lookalike" | "unknown" | "negative"; cat_key: string | null; demo_name: string | null; capture_session: string; coat: string }
const manifest = JSON.parse(readFileSync(path.join(DIR, "manifest.json"), "utf8")) as Item[];
const held = new Set((JSON.parse(readFileSync(path.join(DIR, "roles.json"), "utf8")) as { query: string[] }).query);

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const unit = (v: number[]) => { const n = Math.sqrt(dot(v, v)) || 1; return v.map((x) => x / n); };

async function histogram(jpeg: Buffer): Promise<number[]> {
  const { data } = await sharp(jpeg).resize(96, 96, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const h = new Array<number>(512).fill(0);
  for (let i = 0; i < data.length; i += 3) h[(data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5)]++;
  return unit(h.map(Math.sqrt));
}

interface Feat { file: string; hist: number[]; full: number[]; crop: number[]; cats: number; people: number; usedCrop: boolean; msDetectEmbed: number; msEmbed: number }
const cachePath = path.join(ROOT, ".data", `eval-identify-${MODELS.embed.version}.json`);
const cache: Record<string, Feat> = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : {};
const feats: Feat[] = [];
let n = 0;
for (const m of manifest) {
  if (!cache[m.file]) {
    const img = await sanitiseImage(readFileSync(path.join(DIR, m.file)), { maxEdge: 1280 });
    const t0 = Date.now();
    const full = (await embedImage(img.full)).vector;
    const t1 = Date.now();
    const a = await analyseImage(img.full);
    const t2 = Date.now();
    cache[m.file] = { file: m.file, hist: await histogram(img.full), full, crop: a.embedding.vector, cats: a.cats, people: a.people, usedCrop: a.usedCrop, msEmbed: t1 - t0, msDetectEmbed: t2 - t1 };
    mkdirSync(path.dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, JSON.stringify(cache));
  }
  feats.push(cache[m.file]);
  if (++n % 10 === 0) console.log(`[eval] features ${n}/${manifest.length}`);
}
const featOf = new Map(feats.map((f) => [f.file, f]));
const known = manifest.filter((m) => m.group === "known");
const outside = manifest.filter((m) => m.group === "lookalike" || m.group === "unknown");

type Variant = "hist" | "full" | "crop";
interface FoldResult { queries: number; top1: number; top3: number; scores: { file: string; truth: string | null; top: { cat: string; score: number }[] }[] }

function run(variant: Variant, refs: Item[], queries: Item[], cfgNoFloor: IdentifyConfig): FoldResult {
  let top1 = 0, top3 = 0;
  const scores: FoldResult["scores"] = [];
  for (const q of queries) {
    const qv = featOf.get(q.file)![variant];
    const matches: RefMatch[] = refs.map((r) => ({ catId: r.cat_key!, photoId: r.file, similarity: dot(qv, featOf.get(r.file)![variant]) }));
    const ranked = rankCandidates(matches, cfgNoFloor);
    const truth = q.group === "known" ? q.cat_key : null;
    if (truth) {
      if (ranked[0]?.catId === truth) top1++;
      if (ranked.some((r) => r.catId === truth)) top3++;
    }
    scores.push({ file: q.file, truth, top: ranked.map((r) => ({ cat: r.catId, score: +r.score.toFixed(4) })) });
  }
  return { queries: queries.length, top1, top3, scores };
}

const NOFLOOR: IdentifyConfig = { floor: -1, strong: 2, margin: 0, maxCandidates: 3 };
const foldA = { refs: known.filter((m) => !held.has(m.file)), queries: known.filter((m) => held.has(m.file)) };
const foldB = { refs: foldA.queries, queries: foldA.refs }; // roles swapped, as a robustness check

const report: Record<string, unknown> = {
  generated_at: new Date().toISOString(),
  label: "exploratory — small licensed fixture set, thresholds chosen on this same set",
  model: MODELS.embed, detector: MODELS.detect,
  fixture: { photos: manifest.length, known_cats: new Set(known.map((k) => k.cat_key)).size, references: foldA.refs.length, known_queries: foldA.queries.length, lookalike_queries: manifest.filter((m) => m.group === "lookalike").length, unknown_queries: manifest.filter((m) => m.group === "unknown").length, negatives: manifest.filter((m) => m.group === "negative").length },
  variants: {} as Record<string, unknown>,
};

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(0)}%` : "–");
console.log("\nvariant      fold  top-1        top-3");
for (const v of ["hist", "full", "crop"] as Variant[]) {
  const a = run(v, foldA.refs, foldA.queries, NOFLOOR);
  const b = run(v, foldB.refs, foldB.queries, NOFLOOR);
  const out = run(v, foldA.refs, outside, NOFLOOR);
  console.log(`${v.padEnd(12)} A     ${a.top1}/${a.queries} ${pct(a.top1, a.queries).padEnd(5)}  ${a.top3}/${a.queries} ${pct(a.top3, a.queries)}`);
  console.log(`${v.padEnd(12)} B     ${b.top1}/${b.queries} ${pct(b.top1, b.queries).padEnd(5)}  ${b.top3}/${b.queries} ${pct(b.top3, b.queries)}`);
  // threshold sweep for the open-set question: how often is a cat that is NOT in the gallery suggested anyway?
  const sweep = [];
  for (let floor = 0.3; floor <= 0.851; floor += 0.02) {
    const f = +floor.toFixed(2);
    const knownTop = a.scores.map((s) => ({ ok: s.top[0]?.cat === s.truth, score: s.top[0]?.score ?? 0 }));
    const correctShown = knownTop.filter((k) => k.ok && k.score >= f).length;
    const wrongShown = knownTop.filter((k) => !k.ok && k.score >= f).length;
    const outsideShown = out.scores.filter((s) => (s.top[0]?.score ?? 0) >= f).length;
    sweep.push({ floor: f, known_correct_top1_shown: correctShown, known_wrong_top1_shown: wrongShown, known_nothing_shown: a.queries - correctShown - wrongShown, outside_suggested: outsideShown, outside_total: out.queries });
  }
  (report.variants as Record<string, unknown>)[v] = {
    foldA: { top1: a.top1, top3: a.top3, n: a.queries }, foldB: { top1: b.top1, top3: b.top3, n: b.queries }, sweep,
    known_scores: a.scores, outside_scores: out.scores,
  };
}

// App configuration (src/lib/identify.ts) applied to the app pipeline (crop)
function applied(cfg: IdentifyConfig) {
  const evalSet = (qs: Item[]) => qs.map((q) => {
    const qv = featOf.get(q.file)!.crop;
    const ranked = rankCandidates(foldA.refs.map((r) => ({ catId: r.cat_key!, photoId: r.file, similarity: dot(qv, featOf.get(r.file)!.crop) })), cfg);
    return { q, ranked };
  });
  const k = evalSet(foldA.queries), o = evalSet(outside);
  return {
    config: cfg,
    known: {
      n: k.length,
      top1_shown: k.filter((x) => x.ranked[0]?.catId === x.q.cat_key).length,
      top3_shown: k.filter((x) => x.ranked.some((r) => r.catId === x.q.cat_key)).length,
      wrong_first: k.filter((x) => x.ranked.length && x.ranked[0].catId !== x.q.cat_key).length,
      nothing_shown: k.filter((x) => !x.ranked.length).length,
      closer_band_correct: k.filter((x) => x.ranked[0]?.band === "closer" && x.ranked[0].catId === x.q.cat_key).length,
      closer_band_wrong: k.filter((x) => x.ranked[0]?.band === "closer" && x.ranked[0].catId !== x.q.cat_key).length,
    },
    outside: {
      n: o.length,
      any_suggestion: o.filter((x) => x.ranked.length).length,
      lookalike_any_suggestion: o.filter((x) => x.q.group === "lookalike" && x.ranked.length).length,
      unknown_any_suggestion: o.filter((x) => x.q.group === "unknown" && x.ranked.length).length,
      closer_band: o.filter((x) => x.ranked[0]?.band === "closer").length,
    },
  };
}
report.app_configuration = applied(IDENTIFY);
report.negatives = manifest.filter((m) => m.group === "negative").map((m) => ({ file: m.file, cats_detected: featOf.get(m.file)!.cats, people_detected: featOf.get(m.file)!.people }));
report.detector_on_cat_photos = { photos: known.length + outside.length, no_cat_found: [...known, ...outside].filter((m) => featOf.get(m.file)!.cats === 0).map((m) => m.file), multiple_cats: [...known, ...outside].filter((m) => featOf.get(m.file)!.cats > 1).map((m) => m.file), people_flagged: [...known, ...outside].filter((m) => featOf.get(m.file)!.people > 0).map((m) => m.file) };
const ms = (k: "msEmbed" | "msDetectEmbed") => { const v = feats.map((f) => f[k]).sort((a, b) => a - b); return { median: v[Math.floor(v.length / 2)], p90: v[Math.floor(v.length * 0.9)], max: v[v.length - 1] }; };
report.latency_ms_cpu = { embed_only: ms("msEmbed"), detect_crop_embed: ms("msDetectEmbed"), note: "first call per run includes model load; measured on the development laptop under memory pressure" };

mkdirSync(path.join(ROOT, "docs", "evidence"), { recursive: true });
writeFileSync(path.join(ROOT, "docs", "evidence", "identify-eval.json"), JSON.stringify(report, null, 1));
console.log("\napp configuration:", JSON.stringify(report.app_configuration, null, 1));
console.log("negatives:", JSON.stringify(report.negatives));
console.log("detector:", JSON.stringify(report.detector_on_cat_photos));
console.log("latency:", JSON.stringify(report.latency_ms_cpu));
const cropSweep = ((report.variants as Record<string, { sweep: Record<string, number>[] }>).crop.sweep);
console.log("\ncrop sweep (floor | known correct / wrong / none | outside suggested)");
for (const s of cropSweep) console.log(`${s.floor.toFixed(2)} | ${s.known_correct_top1_shown} / ${s.known_wrong_top1_shown} / ${s.known_nothing_shown} | ${s.outside_suggested}/${s.outside_total}`);
process.exit(0);
