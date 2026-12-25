// Tests by example for the integration functions. Runs under vitest (describe/it globals are not needed) or directly:
//   npx tsx eval/reid/v2/integration/examples.test.ts
// The last example checks the TypeScript head and decision against numbers produced by the Python evaluation code
// (parity.json, written by eval/reid/v2/f03-parity.py), so the app's arithmetic is the arithmetic that was evaluated.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { IDENTIFY_V2, QUALITY_LIMITS } from "./constants";
import { decide } from "./decision";
import { applyHead, parseHead } from "./head";
import { judgeQuality, laplacianVariance, measureQuality, percentile, type QualityMeasures } from "./quality";
import { selectReferences } from "./references";
import { fuseTwoPhotographs, scoreCats, scoreFeatures } from "./scoring";

const here = path.dirname(fileURLToPath(import.meta.url));
const examples: [string, () => void][] = [];
const example = (name: string, fn: () => void) => examples.push([name, fn]);
const unit = (v: number[]) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const good: QualityMeasures = { lapVar: 500, relSharp: 0.15, cropMean: 110, frameP95: 210, frameP5: 30, subjectShortSide: 700, subjectShare: 0.6 };

example("references: three or fewer are all kept, oldest first", () => {
  const refs = [{ photoId: "b", createdAt: "2026-02-01", vector: [1, 0] }, { photoId: "a", createdAt: "2026-01-01", vector: [0, 1] }];
  assert.deepEqual(selectReferences(refs, 3, "diverse"), ["a", "b"]);
  assert.deepEqual(selectReferences(refs, 1, "oldest"), ["a"]);
});
example("references: 'diverse' starts from the most typical view and adds the least similar ones", () => {
  const refs = [
    { photoId: "front1", createdAt: "1", vector: unit([1, 0.05, 0]) }, { photoId: "front2", createdAt: "2", vector: unit([1, 0.1, 0]) }, { photoId: "front3", createdAt: "3", vector: unit([1, 0, 0.05]) },
    { photoId: "side", createdAt: "4", vector: unit([0.5, 1, 0]) }, { photoId: "back", createdAt: "5", vector: unit([0.4, 0, 1]) },
  ];
  assert.deepEqual(selectReferences(refs, 3, "oldest"), ["front1", "front2", "front3"]);
  const d = selectReferences(refs, 3, "diverse");
  assert.equal(d.length, 3);
  assert.ok(d.includes("side") && d.includes("back"), "the two unusual views are kept");
});
example("scoring: nearest reference per cat, stable order, features", () => {
  const ranked = scoreCats([{ catId: "A", photoId: "a1", similarity: 0.7 }, { catId: "A", photoId: "a2", similarity: 0.5 }, { catId: "B", photoId: "b1", similarity: 0.6 }, { catId: "C", photoId: "c1", similarity: Number.NaN }]);
  assert.deepEqual(ranked.map((r) => [r.catId, r.score, r.bestPhotoId]), [["A", 0.7, "a1"], ["B", 0.6, "b1"]]);
  const f = scoreFeatures(ranked)!;
  assert.ok(Math.abs(f.margin - 0.1) < 1e-9 && Math.abs(f.top2mean - 0.6) < 1e-9 && f.viewsBeatingRunnerUp === 0.5 && f.cats === 2);
  assert.equal(scoreCats([{ catId: "A", photoId: "a1", similarity: 0.7 }, { catId: "A", photoId: "a2", similarity: 0.5 }], "mean-of-best-two")[0].score, 0.6);
  assert.equal(scoreFeatures([]), null);
});
example("scoring: a second photograph averages the per-cat scores", () => {
  const a = scoreCats([{ catId: "A", photoId: "a1", similarity: 0.6 }, { catId: "B", photoId: "b1", similarity: 0.62 }]);
  const b = scoreCats([{ catId: "A", photoId: "a1", similarity: 0.8 }, { catId: "B", photoId: "b1", similarity: 0.5 }]);
  const fused = fuseTwoPhotographs(a, b);
  assert.equal(fused[0].catId, "A");
  assert.ok(Math.abs(fused[0].score - 0.7) < 1e-9);
});
example("quality: a sharp dark cat in a lit scene is assessable; an unlit frame is not", () => {
  assert.equal(judgeQuality({ ...good, cropMean: 30 }, QUALITY_LIMITS).assessable, true, "dark fur is not a fault");
  assert.deepEqual(judgeQuality({ ...good, frameP95: 40 }, QUALITY_LIMITS).issues, ["too_dark"]);
  assert.deepEqual(judgeQuality({ ...good, subjectShortSide: 60 }, QUALITY_LIMITS).issues, ["subject_too_small"]);
  assert.deepEqual(judgeQuality({ ...good, relSharp: 0.005 }, QUALITY_LIMITS).issues, ["too_blurred"]);
  assert.deepEqual(judgeQuality({ ...good, relSharp: 0.02, subjectShortSide: 200 }, QUALITY_LIMITS), { assessable: true, issues: [], advice: ["move_closer_or_crop", "hold_steady"] });
});
example("quality: measurements on synthetic pixels", () => {
  const flat = { data: new Uint8Array(64 * 64).fill(100), width: 64, height: 64 };
  const checks = { data: Uint8Array.from({ length: 64 * 64 }, (_, i) => (((i % 64) >> 2) + ((i / 64) >> 2)) % 2 ? 200 : 50), width: 64, height: 64 };
  assert.equal(laplacianVariance(flat).lapVar, 0);
  assert.ok(laplacianVariance(checks).lapVar > 1000);
  assert.equal(percentile(flat, 0.95), 100);
  const m = measureQuality(checks, flat, { width: 300, height: 200 }, { width: 1200, height: 800 });
  assert.equal(m.subjectShortSide, 200);
  assert.ok(Math.abs(m.subjectShare - 0.0625) < 1e-9 && m.frameP95 === 100 && m.relSharp > 0.1);
});
example("decision: the four outcomes", () => {
  const cfg = { similarityFloor: 0.5, show: { weights: { s1: 10, margin: 20 }, bias: -7 }, showThreshold: 0, accept: { weights: { s1: 10, margin: 40 }, bias: -10 }, acceptThreshold: 0, maxCandidates: 3, aggregation: "nearest" as const };
  const rows = (a: number, b: number, c: number) => [{ catId: "A", photoId: "a", similarity: a }, { catId: "B", photoId: "b", similarity: b }, { catId: "C", photoId: "c", similarity: c }];
  assert.equal(decide({ matches: rows(0.9, 0.2, 0.1), catsFound: 0 }, cfg).outcome, "cannot_assess");
  const dark = decide({ matches: rows(0.9, 0.2, 0.1), catsFound: 1, quality: { ...good, frameP95: 40 } }, cfg, QUALITY_LIMITS);
  assert.ok(dark.outcome === "cannot_assess" && dark.reason === "too_dark");
  const none = decide({ matches: rows(0.45, 0.2, 0.1), catsFound: 1 }, cfg);
  assert.ok(none.outcome === "no_clear_match" && none.candidates.length === 0 && none.similarLooking.length === 3, "below the similarity floor nothing is suggested, whatever the lead");
  const crowded = decide({ matches: rows(0.62, 0.61, 0.6), catsFound: 1 }, cfg);
  assert.equal(crowded.outcome, "no_clear_match", "no lead over the runner-up: the show score stays below its threshold");
  const possible = decide({ matches: rows(0.66, 0.6, 0.3), catsFound: 1 }, cfg);
  assert.ok(possible.outcome === "possible" && possible.candidates.map((c) => c.catId).join() === "A,B" && possible.candidates.every((c) => c.band === "possible"), "C is below the floor and is not listed");
  const sure = decide({ matches: rows(0.8, 0.55, 0.3), catsFound: 1 }, cfg);
  assert.ok(sure.outcome === "suggested" && sure.candidates[0].band === "closer" && sure.candidates[1].band === "possible");
  assert.equal(decide({ matches: [], catsFound: 1 }, cfg).outcome, "no_clear_match", "an empty gallery");
});
example("head and decision: same numbers as the Python evaluation code", () => {
  const p = path.join(here, "parity.json");
  if (!existsSync(p)) { console.log("   (parity.json not present: skipped)"); return; }
  const parity = JSON.parse(readFileSync(p, "utf8")) as { vectors: { input: number[]; output: number[] }[]; decisions: { s: number[]; shown: number; highlighted: boolean }[] };
  const head = parseHead(JSON.parse(readFileSync(path.join(here, "head-v2.json"), "utf8")));
  for (const v of parity.vectors) {
    const out = applyHead(head, v.input);
    const worst = Math.max(...out.map((x, i) => Math.abs(x - v.output[i])));
    assert.ok(worst < 2e-4, `head output differs from the evaluation by ${worst}`);
  }
  for (const d of parity.decisions) {
    const r = decide({ matches: d.s.map((s, i) => ({ catId: `c${i}`, photoId: `p${i}`, similarity: s })), catsFound: 1 }, IDENTIFY_V2);
    assert.equal(r.candidates.length, d.shown, `shown candidates for scores ${d.s}`);
    assert.equal(r.outcome === "suggested", d.highlighted, `highlight for scores ${d.s}`);
  }
});

const g = globalThis as { describe?: (n: string, f: () => void) => void; it?: (n: string, f: () => void) => void };
if (g.describe && g.it) g.describe("reid v2 integration examples", () => { for (const [n, f] of examples) g.it!(n, f); });
else { for (const [n, f] of examples) { f(); console.log(`ok  ${n}`); } console.log(`${examples.length} examples passed`); }
