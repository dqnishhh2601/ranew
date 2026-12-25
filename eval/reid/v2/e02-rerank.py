"""B4 — rerank the shortlist with cheap local descriptors (never a global search).

  python eval/reid/v2/e02-rerank.py [--system base|head]   → docs/evidence/reid-v2/parts/e02-rerank.<system>.json

For each query the five best cats by the global score are compared again, on the cat crop, with
  orb     ORB keypoints + ratio test + RANSAC similarity transform; evidence = geometric inliers (best of the cat's references)
  tokens  DINOv2 patch tokens from the SAME forward pass; mutual nearest neighbours among foreground tokens
Measured: (1) reranking by the local evidence alone, (2) global score + λ·local evidence with λ chosen on the other
development half, (3) the local evidence of the first candidate as one more input of the decision model (B5 protocol),
(4) the cost per query. A pair with too few keypoints gives no evidence and leaves the global order untouched.
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, write_json
from core import auroc, rates, rounded
from decision import mc_gate, table
from fast import Arr, counts_fixed
from local import ORB_PARAMS, TOKEN_PARAMS, Orb, PairCache, TokenStore, orb_pair, token_pair
from systems import HALVES, build, pool, HEAD

SYSTEM = sys.argv[sys.argv.index("--system") + 1] if "--system" in sys.argv else "head"
K = 5
t0 = time.time()
base, _ = build()
BUDGET = (lambda c: c["unknown_any_suggestion"] / c["unknown"])(counts_fixed(Arr(base), np.arange(len(base)), floor=0.815, strong=0.85, margin=0.05))
scored, galleries = (base, build()[1]) if SYSTEM == "base" else build(head=HEAD)
A = Arr(scored)

stores, orbs, caches = {}, {}, {}
for h in HALVES:
    orbs[h] = Orb(h); caches[h] = (PairCache(f"orb.{h}"), PairCache(f"tok.{h}"))
    try: stores[h] = TokenStore(h)
    except FileNotFoundError: stores[h] = None
refs_of = {h: {} for h in HALVES}
for h in HALVES:
    for r in galleries[h]: refs_of[h].setdefault(r["identity"], []).append(r["key"])

FEATS = ["inliers", "mnn_fg", "mnn_fg_share", "chamfer_fg"]
local = []   # per query: {identity: {feature: best over its references}}
new_pairs = 0
for i, sc in enumerate(scored):
    h = sc.pool; oc, tc = caches[h]
    d = {}
    for ident, _, _ in sc.ranked[:K]:
        best = {}
        for rk in refs_of[h][ident]:
            before = len(oc.d)
            o = oc.get(sc.key, rk, lambda: orb_pair(orbs[h], sc.key, orbs[h], rk)); new_pairs += len(oc.d) - before
            vals = {"inliers": o["inliers"], "usable": float(o["usable"])}
            if stores[h] is not None:
                vals.update({k: v for k, v in tc.get(sc.key, rk, lambda: token_pair(stores[h], sc.key, stores[h], rk)).items() if k in FEATS})
            for k, v in vals.items(): best[k] = max(best.get(k, -1e9), v)
        d[ident] = best
    local.append(d)
    if i % 100 == 0: print(f"pairs for query {i}/{len(scored)}  ({time.time() - t0:.0f}s)", flush=True)
for h in HALVES:
    for c in caches[h]: c.save()
have_tokens = all(stores[h] is not None for h in HALVES)
feats = FEATS if have_tokens else ["inliers"]
known = A.known; nk = int(known.sum())
half = np.asarray([s.pool for s in scored])


def reranked(f, lam, sd_g, mu_l, sd_l):
    """Order of the shortlist by global + λ·standardised local evidence; lam=None → local evidence alone."""
    top1 = np.zeros(A.n, bool); top3 = np.zeros(A.n, bool)
    for i, sc in enumerate(scored):
        short = sc.ranked[:K]
        if lam is None: order = sorted(short, key=lambda x: (-local[i][x[0]][f], -x[1]))
        else: order = sorted(short, key=lambda x: -(x[1] + lam * sd_g * (local[i][x[0]][f] - mu_l) / sd_l))
        ids = [x[0] for x in order]
        top1[i] = ids[0] == sc.identity; top3[i] = sc.identity in ids[:3]
    return top1, top3


out_feats = {}
for f in feats:
    allv = np.asarray([v[f] for d in local for v in d.values()]); glob = np.asarray([x[1] for sc in scored for x in sc.ranked[:K]])
    t1, t3 = reranked(f, None, 1, 0, 1)
    res = {"rerank_by_local_evidence_alone": {"top1": int((t1 & known).sum()), "top3": int((t3 & known).sum())}}
    # λ chosen on one half, applied to the other
    grid = [0.0, 0.1, 0.25, 0.5, 1.0]
    per = {lam: reranked(f, lam, glob.std(), allv.mean(), allv.std() + 1e-9) for lam in grid}
    cf1 = cf3 = 0; chosen = {}
    for h in HALVES:
        other = half != h
        best = max(grid, key=lambda lam: ((per[lam][0] & known & other).sum(), (per[lam][1] & known & other).sum(), -lam))
        chosen[h] = best
        cf1 += int((per[best][0] & known & ~other).sum()); cf3 += int((per[best][1] & known & ~other).sum())
    res["fused_with_global_score"] = {"lambda_grid": grid, "top1_by_lambda": {str(l): int((per[l][0] & known).sum()) for l in grid}, "top3_by_lambda": {str(l): int((per[l][1] & known).sum()) for l in grid},
                                      "lambda_chosen_on_other_half": chosen, "cross_fitted_top1": cf1, "cross_fitted_top3": cf3}
    first = np.asarray([local[i][sc.ranked[0][0]][f] for i, sc in enumerate(scored)], dtype=float)
    res["first_candidate_evidence"] = {"auroc_first_candidate_correct_vs_unknown": round(auroc(first[known & (A.tr == 1)], first[~known]), 4),
                                       "median_when_correct": float(np.median(first[known & (A.tr == 1)])), "median_when_wrong": float(np.median(first[known & (A.tr != 1)])), "median_for_unknown_cats": float(np.median(first[~known]))}
    out_feats[f] = res
    print(f, res["rerank_by_local_evidence_alone"], "fused cross-fitted", cf1, cf3, "of", nk, "| global", int(((A.tr == 1) & known).sum()), int(((A.tr <= 3) & known).sum()), flush=True)

# (3) as a decision input
F, y_show, y_acc, _ = table(scored, lambda sc: pool(sc.pool).quality.get(sc.key), None,
                            extra={f"first_{f}": [np.log1p(max(0.0, local[i][sc.ranked[0][0]][f])) if f == "inliers" else local[i][sc.ranked[0][0]][f] for i, sc in enumerate(scored)] for f in feats})
decision = []
for label, names in [("score + margin", ["s1", "margin"])] + [(f"score + margin + {f} of the first candidate", ["s1", "margin", f"first_{f}"]) for f in feats]:
    c = mc_gate(A, F, y_show, y_acc, names, names, BUDGET)
    decision.append({"features": names, "label": label, "test_counts_summed": c, "test_rates": rounded(rates(c))})
    r = rates(c); print(f"{label:<60} true-known {r['known_true_suggestion_rate']:.3f} unknown-false {r['unknown_false_suggestion_rate']:.3f} acc-prec {r['accepted_top1_precision']} acc-cov {r['accepted_known_coverage']:.3f}", flush=True)

# (4) cost: medians of repeated timings on 40 pairs (shared machine: noisy)
g = np.random.default_rng(1)
sample = [(scored[i], refs_of[scored[i].pool][scored[i].ranked[0][0]][0]) for i in g.permutation(A.n)[:40]]
def timed(fn, reps=3):
    ms = []
    for _ in range(reps):
        for sc, rk in sample:
            t = time.perf_counter(); fn(sc, rk); ms.append((time.perf_counter() - t) * 1000)
    return round(float(np.median(ms)), 2)
fresh = {h: Orb(h) for h in HALVES}
def orb_cold(sc, rk):
    fresh[sc.pool]._c.clear(); orb_pair(fresh[sc.pool], sc.key, fresh[sc.pool], rk)
def orb_match_only(sc, rk):
    orb_pair(orbs[sc.pool], sc.key, orbs[sc.pool], rk)
for sc, rk in sample: orb_pair(orbs[sc.pool], sc.key, orbs[sc.pool], rk)
cost = {"orb_ms_per_pair_including_keypoints_of_both_images": timed(orb_cold), "orb_ms_per_pair_matching_and_ransac_only": timed(orb_match_only),
        "pairs_per_query": f"{K} cats × up to 3 references = up to {K * 3}", "note": "Python/OpenCV on a shared, saturated laptop; medians of 120 timings"}
if have_tokens:
    cost["tokens_ms_per_pair"] = timed(lambda sc, rk: token_pair(stores[sc.pool], sc.key, stores[sc.pool], rk))
    cost["tokens_storage_per_reference"] = "256 tokens × 384 numbers (98 KB as 8-bit) per reference photograph: 46 times the 384-number vector stored today"

usable = np.asarray([local[i][sc.ranked[0][0]]["usable"] for i, sc in enumerate(scored)])
write_json(os.path.join(EVID, "parts", f"e02-rerank.{SYSTEM}.json"), {
    "system": SYSTEM, "shortlist": K, "orb": ORB_PARAMS, "tokens": TOKEN_PARAMS if have_tokens else "not available",
    "global": {"top1": int(((A.tr == 1) & known).sum()), "top3": int(((A.tr <= 3) & known).sum()), "known": nk, "true_cat_in_shortlist": int(((A.tr <= K) & known).sum())},
    "share_of_queries_with_usable_orb_evidence_for_first_candidate": round(float(usable.mean()), 4),
    "by_evidence": out_feats, "as_decision_input": decision, "cost": cost, "unknown_budget": round(BUDGET, 4),
})
print("written", round(time.time() - t0), "s; new orb pairs", new_pairs)
