// From per-reference similarities to per-cat scores and the few numbers the decision rule reads.
// Types follow src/lib/identify.ts (RefMatch in, a Ranked-like object out). Pure and deterministic.

export interface RefMatch { catId: string; photoId: string; similarity: number }
export type Aggregation = "nearest" | "mean-of-best-two";

export interface CatScore {
  catId: string;
  /** The cat's score under the chosen aggregation. */
  score: number;
  /** Its single best reference: the photograph to show beside the person's own. */
  bestPhotoId: string;
  refs: number;
  /** Similarities to its admitted references, best first. */
  sims: number[];
}

/** One score per cat, best first; ties broken by catId so the order is stable (as rankCandidates does). */
export function scoreCats(matches: readonly RefMatch[], aggregation: Aggregation = "nearest"): CatScore[] {
  const byCat = new Map<string, RefMatch[]>();
  for (const m of matches) {
    if (!Number.isFinite(m.similarity)) continue;
    const list = byCat.get(m.catId) ?? [];
    list.push(m);
    byCat.set(m.catId, list);
  }
  const out: CatScore[] = [];
  for (const [catId, list] of byCat) {
    list.sort((a, b) => b.similarity - a.similarity || a.photoId.localeCompare(b.photoId));
    const sims = list.map((m) => m.similarity);
    const score = aggregation === "nearest" || sims.length === 1 ? sims[0] : (sims[0] + sims[1]) / 2;
    out.push({ catId, score, bestPhotoId: list[0].photoId, refs: list.length, sims });
  }
  return out.sort((a, b) => b.score - a.score || a.catId.localeCompare(b.catId));
}

/** What the decision rule looks at. Similarities are cosines; none of these is a probability. */
export interface ScoreFeatures {
  /** Best cat's score. */
  s1: number;
  /** Lead of the best cat over the best DIFFERENT cat (0 when the gallery holds one cat). */
  margin: number;
  /** Mean of the best cat's two best references (equals s1 when it has one). */
  top2mean: number;
  /** Share of the best cat's references that beat the runner-up cat: agreement across its reference views. */
  viewsBeatingRunnerUp: number;
  /** Cats compared. */
  cats: number;
}
export function scoreFeatures(ranked: readonly CatScore[]): ScoreFeatures | null {
  if (!ranked.length) return null;
  const top = ranked[0];
  const s2 = ranked.length > 1 ? ranked[1].score : 0;
  return {
    s1: top.score,
    margin: ranked.length > 1 ? top.score - s2 : 0,
    top2mean: top.sims.length > 1 ? (top.sims[0] + top.sims[1]) / 2 : top.sims[0],
    viewsBeatingRunnerUp: top.sims.filter((s) => s > s2).length / top.sims.length,
    cats: ranked.length,
  };
}

/** Optional second photograph of the same animal (the person confirms it is the same cat): average the two per-cat scores. */
export function fuseTwoPhotographs(a: readonly CatScore[], b: readonly CatScore[]): CatScore[] {
  const other = new Map(b.map((c) => [c.catId, c]));
  const out: CatScore[] = [];
  for (const c of a) {
    const d = other.get(c.catId);
    if (!d) continue; // both photographs are compared with the same gallery; a cat missing on one side is not scored
    const keep = c.score >= d.score ? c : d;
    out.push({ catId: c.catId, score: (c.score + d.score) / 2, bestPhotoId: keep.bestPhotoId, refs: c.refs, sims: keep.sims });
  }
  return out.sort((x, y) => y.score - x.score || x.catId.localeCompare(y.catId));
}
