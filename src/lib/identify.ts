// Ranking for "Identify". Pure and deterministic so the evaluation and the app share one rule.
//
// The thresholds were fixed on development photographs and then tested once on cats the model had never seen
// (docs/evidence/reid/report.md, "secondary" configuration: this encoder unchanged, at most three references per
// cat). Result on that final set: a cat that is NOT enrolled was offered a match for 10 of 93 photographs; an
// enrolled cat was offered its true match for 17 of 73. The release gates were missed, so the app calls this an
// experimental preview. With the earlier floor of 0.62, 86 of the 93 unknown cats were offered a match.
// Similarity is not a probability and the app never shows it as one.
export interface IdentifyConfig {
  /** Below this, a cat is not suggested at all. */
  floor: number;
  /** At or above this (and clear of the runner-up by `margin`) a candidate is described as a closer match. */
  strong: number;
  margin: number;
  maxCandidates: number;
}

export const IDENTIFY: IdentifyConfig = { floor: 0.815, strong: 0.85, margin: 0.05, maxCandidates: 3 };
/** Reference photographs per cat that take part in matching. api.match_refs (migration 0009) applies the same number. */
export const REFERENCES_PER_CAT = 3;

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

/**
 * When nothing reaches the floor: the nearest cats by appearance, for a person to compare by eye.
 * This is NOT a match. In the evaluation the true cat was among the nearest three for 65 of 73 photographs of
 * enrolled cats, which makes the list a useful place to start looking; for a cat that is not enrolled every
 * entry is a different cat, which is why the app labels the list "similar-looking, not a match".
 */
export function similarLooking(matches: RefMatch[], cfg: IdentifyConfig = IDENTIFY): Ranked[] {
  if (rankCandidates(matches, cfg).length) return [];
  return rankCandidates(matches, { ...cfg, floor: -Infinity, strong: Infinity });
}
