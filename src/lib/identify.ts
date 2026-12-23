// Ranking for "Identify". Pure and deterministic so the evaluation script and the app share one rule.
// Thresholds come from eval/identify.ts on the licensed fixture set (see docs/evidence/model-evaluation.md):
// they favour suggesting nothing over suggesting the wrong cat. Similarity is not a probability and the
// app never shows it as one.
export interface IdentifyConfig {
  /** Below this, a cat is not suggested at all. */
  floor: number;
  /** At or above this (and clear of the runner-up by `margin`) a candidate is described as a closer match. */
  strong: number;
  margin: number;
  maxCandidates: number;
}

export const IDENTIFY: IdentifyConfig = { floor: 0.62, strong: 0.72, margin: 0.05, maxCandidates: 3 };

export interface RefMatch { catId: string; photoId: string; similarity: number }
export interface Ranked { catId: string; score: number; bestPhotoId: string; refs: number; band: "closer" | "possible" }

export function rankCandidates(matches: RefMatch[], cfg: IdentifyConfig = IDENTIFY): Ranked[] {
  const byCat = new Map<string, RefMatch[]>();
  for (const m of matches) {
    if (!Number.isFinite(m.similarity)) continue;
    const list = byCat.get(m.catId) ?? [];
    list.push(m);
    byCat.set(m.catId, list);
  }
  const scored = [...byCat.entries()].map(([catId, list]) => {
    list.sort((a, b) => b.similarity - a.similarity);
    return { catId, score: list[0].similarity, bestPhotoId: list[0].photoId, refs: list.length };
  });
  scored.sort((a, b) => b.score - a.score || a.catId.localeCompare(b.catId));
  const kept = scored.filter((s) => s.score >= cfg.floor).slice(0, cfg.maxCandidates);
  return kept.map((s, i) => ({
    ...s,
    band: i === 0 && s.score >= cfg.strong && (kept.length === 1 || s.score - kept[1].score >= cfg.margin) ? "closer" : "possible",
  }));
}
