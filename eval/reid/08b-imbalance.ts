// Step 8b — development-only diagnostic: bias toward cats with more reference photographs, tested directly.
//   npx tsx eval/reid/08b-imbalance.ts
// The reference pool of this dataset is nearly balanced (most gallery cats hold 6–8 references), so the natural
// experiment in 08-benchmark.ts has little power. Here imbalance is created on purpose: a random half of the gallery
// cats keep ONE reference ("few"), the other half keep their whole pool of up to eight ("many"). With per-cat BEST
// similarity, how much more often is a "many" cat wrongly ranked first, and how much worse do "few" cats fare as the
// true answer? The same is repeated with every cat capped at the frozen cap (balanced control).
// Reads the development partition only. It was added after the freeze and changes nothing that was frozen.
// Output: .data/reid/work/imbalance.dev.json
import path from "node:path";
import { WORK, readJson, rng, round, shuffled, writeJson } from "./lib/common";
import { manifestPath, type Manifest, type ManifestItem } from "./lib/manifest";
import { fitOnDevelopment, rankQueries, variantName, vectors, type Variant } from "./lib/metrics";

const m = readJson<Manifest>(manifestPath("dev"));
const REPEATS = 10;
const variants: Variant[] = [
  { encoder: "dinov2-small.fp32", view: "crop", feature: "cls" },
  { encoder: "dinov2-small.fp32", view: "crop", feature: "cls", post: "centre" },
];
const ids = [...new Set(m.items.filter((i) => i.role === "reference").map((i) => i.identity))].sort();
const enrolled = new Set(m.identities.filter((i) => i.kind === "enrolled").map((i) => i.id));

const out = variants.map((v) => {
  const vec = vectors("dev", v, fitOnDevelopment(v));
  const run = (refs: (many: Set<string>) => ManifestItem[]) => {
    const t = { wrongFirst: 0, wrongFirstToMany: 0, knownMany: 0, knownManyTop1: 0, knownFew: 0, knownFewTop1: 0, manyShare: 0 };
    for (let rep = 0; rep < REPEATS; rep++) {
      const many = new Set(shuffled(ids, rng(20261224 + rep)).slice(0, Math.floor(ids.length / 2)));
      t.manyShare += many.size / ids.length / REPEATS;
      for (const r of rankQueries(m, vec, 8, refs(many))) {
        const top = r.ranked[0].identity;
        if (top !== r.identity) { t.wrongFirst++; if (many.has(top)) t.wrongFirstToMany++; }
        if (r.known && enrolled.has(r.identity)) {
          if (many.has(r.identity)) { t.knownMany++; if (top === r.identity) t.knownManyTop1++; } else { t.knownFew++; if (top === r.identity) t.knownFewTop1++; }
        }
      }
    }
    return {
      share_of_gallery_cats_in_the_many_group: round(t.manyShare, 3),
      wrong_first_ranks: t.wrongFirst, share_won_by_the_many_group: round(t.wrongFirstToMany / t.wrongFirst, 3),
      top1_when_true_cat_is_in_the_many_group: round(t.knownManyTop1 / t.knownMany, 3), known_queries_many: t.knownMany,
      top1_when_true_cat_is_in_the_few_group: round(t.knownFewTop1 / t.knownFew, 3), known_queries_few: t.knownFew,
    };
  };
  const pool = m.items.filter((i) => i.role === "reference");
  return {
    variant: variantName(v), repeats: REPEATS,
    imbalanced_1_vs_8: run((many) => pool.filter((i) => (many.has(i.identity) ? true : (i.order ?? 0) < 1))),
    balanced_cap_5: run(() => pool.filter((i) => (i.order ?? 0) < 5)),
    balanced_cap_1: run(() => pool.filter((i) => (i.order ?? 0) < 1)),
  };
});
writeJson(path.join(WORK, "imbalance.dev.json"), { partition: "dev", generated_at: new Date().toISOString(), note: "Development-only diagnostic added after the freeze; it changes nothing that was frozen. 'many'/'few' are random halves of the gallery cats; in the balanced rows the halves are labels only.", results: out });
for (const o of out) for (const k of ["imbalanced_1_vs_8", "balanced_cap_5", "balanced_cap_1"] as const) console.log(`[imbalance] ${o.variant.padEnd(42)} ${k.padEnd(18)} ${JSON.stringify(o[k])}`);
