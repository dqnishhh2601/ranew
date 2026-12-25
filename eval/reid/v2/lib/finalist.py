"""The candidate finalists as data + three functions, shared by development (e08), the freeze (f01) and the holdout (h11).

  F1  head + similarity floor + (best score, lead) gate                      pure arithmetic: ships as TypeScript
  F2  F1 + ORB geometric inliers between the photograph and the first candidate's references as a third decision
      input (experimental: needs an OpenCV build in the worker and stored ORB descriptors per reference)
"""
import numpy as np
from decision import accept_threshold, calibrate_gate, fit, score, table
from fast import gate_masks, split_groups
from local import Orb, PairCache, orb_pair

SPECS = {
    "F1": {"features": ["s1", "margin"], "floor_budget_multiple": 3.0, "orb": False},
    "F2": {"features": ["s1", "margin", "first_inliers"], "floor_budget_multiple": 3.0, "orb": True},
}


def first_inliers(scored, galleries):
    """log(1 + best ORB inlier count between the query and the references of its FIRST candidate)."""
    refs_of = {}
    for h, refs in galleries.items():
        for r in refs: refs_of.setdefault((h, r["identity"]), []).append(r["key"])
    orbs, caches, out = {}, {}, []
    for sc in scored:
        h = sc.pool
        if h not in orbs: orbs[h] = Orb(h); caches[h] = PairCache(f"orb.{h}")
        out.append(np.log1p(max(caches[h].get(sc.key, rk, lambda: orb_pair(orbs[h], sc.key, orbs[h], rk))["inliers"] for rk in refs_of[(h, sc.ranked[0][0])])))
    for c in caches.values(): c.save()
    return out


def features(scored, galleries, quality_of, spec):
    extra = {"first_inliers": first_inliers(scored, galleries)} if spec["orb"] else None
    return table(scored, quality_of, None, extra)   # → F, y_show, y_accept, known


def freeze(A, F, y_show, y_acc, spec, budget, accept_level, stable=False, folds=5, seed=20261229):
    """Coefficients from ALL development queries; thresholds from out-of-fold scores (identity-grouped 5-fold), so no
    threshold is set on a score produced by a model that saw that identity."""
    names = spec["features"]
    g = np.random.default_rng(seed)
    parts = split_groups(A, g, [1 / folds] * folds)
    zs = np.zeros(A.n); za = np.zeros(A.n)
    for i, test in enumerate(parts):
        train = np.concatenate([p for j, p in enumerate(parts) if j != i])
        zs[test] = score(fit(F, names, y_show, train), F, test); za[test] = score(fit(F, names, y_acc, train), F, test)
    idx = np.arange(A.n)
    floor, thr = calibrate_gate(zs, F["s1"], A.known, idx, budget, spec["floor_budget_multiple"])
    gate = (zs >= thr) & (F["s1"] >= floor)
    t_acc = accept_threshold(za, y_acc, idx, gate, accept_level, stable)
    r = lambda m: {"features": m["features"], "weights": [round(w, 5) for w in m["weights"]], "bias": round(m["bias"], 5)}
    params = {"similarity_floor": round(floor, 4), "show": r(fit(F, names, y_show, idx)), "show_threshold": round(thr, 4), "accept": r(fit(F, names, y_acc, idx)), "accept_threshold": round(t_acc, 4) if np.isfinite(t_acc) else None,
              "max_candidates": 3, "inputs": {"s1": "best cat's score", "margin": "its lead over the best other cat", "first_inliers": "log(1 + ORB inliers with the first candidate's references)"}}
    oof = gate_masks(A, idx, gate, za >= t_acc, floor)
    return params, oof


def apply(A, F, params):
    """→ (shown_any, shown_true, shown_first_true, highlighted, n_shown) for every query."""
    zs, za = score(params["show"], F), score(params["accept"], F)
    gate = (F["s1"] >= params["similarity_floor"]) & (zs >= params["show_threshold"])
    hl = za >= (params["accept_threshold"] if params["accept_threshold"] is not None else float("inf"))
    return gate_masks(A, np.arange(A.n), gate, hl, params["similarity_floor"]), zs, za
