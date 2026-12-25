// Which approved reference photographs of a cat take part in matching.
//
// Shipped today (db/migrations/0009): the three OLDEST approved references. In the evaluation that choice gave fewer
// true suggestions than a spread of views, because the first photographs of a cat usually come from one sitting.
// `selectReferences(..., "diverse")` needs no label and no capture date: it works on the stored vectors alone.
//
// Pure and deterministic. Never called on an unapproved photograph: the caller passes approved references only, and
// calls it again whenever a reference is added, withdrawn, held or re-embedded (the result is a cache, not a record).

export interface ReferenceVector {
  photoId: string;
  /** ISO timestamp or any sortable string; only used for the "oldest" order and for stable tie-breaking. */
  createdAt: string;
  /** Unit-length embedding (same model version for every entry). */
  vector: ArrayLike<number>;
}
export type ReferenceSelection = "oldest" | "diverse";

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/**
 * At most `cap` references of ONE cat.
 *   oldest  — by createdAt, then photoId (the shipped rule)
 *   diverse — farthest-point choice: start with the photograph most similar to all the others (the most typical
 *             view), then keep adding the photograph whose best similarity to those already chosen is lowest.
 * With `cap` or fewer references every one is returned, oldest first.
 */
export function selectReferences(refs: readonly ReferenceVector[], cap: number, method: ReferenceSelection): string[] {
  const ordered = [...refs].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.photoId.localeCompare(b.photoId)));
  if (cap <= 0) return [];
  if (ordered.length <= cap || method === "oldest") return ordered.slice(0, cap).map((r) => r.photoId);
  const n = ordered.length;
  const sim: number[][] = ordered.map((a) => ordered.map((b) => dot(a.vector, b.vector)));
  let first = 0, best = -Infinity;
  for (let i = 0; i < n; i++) { const s = sim[i].reduce((x, y) => x + y, 0); if (s > best) { best = s; first = i; } }
  const chosen = [first];
  while (chosen.length < cap) {
    let pick = -1, lowest = Infinity;
    for (let i = 0; i < n; i++) {
      if (chosen.includes(i)) continue;
      const nearest = Math.max(...chosen.map((c) => sim[i][c]));
      if (nearest < lowest) { lowest = nearest; pick = i; }
    }
    chosen.push(pick);
  }
  return chosen.map((i) => ordered[i].photoId);
}
