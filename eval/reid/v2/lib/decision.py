"""B5 — a small regularised open-set decision model on out-of-fold development scores.

Two logistic models with a handful of inputs each (L2-regularised, inputs standardised):
  show    "the right cat is plausibly among the first three"   → opens the gate: up to three POSSIBLE candidates
  accept  "the first candidate is the right cat"               → the first candidate is HIGHLIGHTED
Their outputs are decision scores. They are compared with thresholds chosen on separate identities; they are never
shown to a person and are not probabilities of identity (the share of unknown cats in real use is not known).
"""
import numpy as np

FEATURE_SETS = {
    "score only (fixed threshold)": ["s1"],
    "score + margin": ["s1", "margin"],
    "score + margin + agreement": ["s1", "margin", "top2mean", "views_beating_runner_up"],
    "… + image quality": ["s1", "margin", "top2mean", "views_beating_runner_up", "log_rel_sharp", "subject_share"],
    "… + raw-encoder score": ["s1", "margin", "top2mean", "views_beating_runner_up", "raw_s1", "raw_margin", "raw_agrees"],
}


def table(scored, quality_of, raw_by_key=None, extra=None):
    """→ (dict feature → array, y_show, y_accept, known). `quality_of(sc)` returns the quality measures of a query."""
    f = {k: [] for k in ("s1", "margin", "top2mean", "views_beating_runner_up", "log_rel_sharp", "subject_share", "raw_s1", "raw_margin", "raw_agrees")}
    for sc in scored:
        for k in ("s1", "margin", "top2mean", "views_beating_runner_up"):
            f[k].append(sc.feat[k])
        q = quality_of(sc) or {}
        f["log_rel_sharp"].append(np.log(max(1e-4, q.get("relSharp", 0.15))))
        f["subject_share"].append(q.get("subjectShare", 0.6))
        r = raw_by_key.get(sc.key) if raw_by_key else None
        f["raw_s1"].append(r.feat["s1"] if r else 0.0)
        f["raw_margin"].append(r.feat["margin"] if r else 0.0)
        f["raw_agrees"].append(float(r.ranked[0][0] == sc.ranked[0][0]) if r else 0.0)
    f = {k: np.asarray(v, dtype=float) for k, v in f.items()}
    for k, v in (extra or {}).items():
        f[k] = np.asarray(v, dtype=float)
    tr = np.asarray([sc.true_rank() or 99 for sc in scored])
    known = np.asarray([sc.known for sc in scored])
    return f, (known & (tr <= 3)).astype(int), (known & (tr == 1)).astype(int), known


def fit(F, names, y, idx, C=1.0):
    """L2-regularised logistic regression by Newton steps (penalty 1/C on the standardised weights, none on the bias).
    Plain numpy so that the fit is exactly reproducible and has no library-version dependence."""
    X = np.stack([F[n][idx] for n in names], axis=1)
    mu, sd = X.mean(0), X.std(0) + 1e-9
    Z = np.hstack([(X - mu) / sd, np.ones((len(X), 1))])
    t = y[idx].astype(float)
    w = np.zeros(Z.shape[1])
    P = np.eye(Z.shape[1]) / C; P[-1, -1] = 0.0
    for _ in range(50):
        p = 1 / (1 + np.exp(-np.clip(Z @ w, -30, 30)))
        g = Z.T @ (p - t) + P @ w
        H = (Z * (p * (1 - p))[:, None]).T @ Z + P + 1e-9 * np.eye(Z.shape[1])
        step = np.linalg.solve(H, g)
        w -= step
        if np.abs(step).max() < 1e-8:
            break
    return {"features": list(names), "weights": [float(x) for x in w[:-1] / sd], "bias": float(w[-1] - (w[:-1] * mu / sd).sum()), "C": C}


def score(model, F, idx=None):
    X = np.stack([F[n] if idx is None else F[n][idx] for n in model["features"]], axis=1)
    return X @ np.asarray(model["weights"]) + model["bias"]   # log-odds scale; a decision score, not a probability


# ───────── the three-way Monte-Carlo protocol (fit / calibrate / test), shared by e02, e03 and e04 ─────────
from fast import add_counts, budget_threshold, counts_from_masks, gate_masks, split_groups


def accept_threshold(z_acc, y_acc, idx, gate_open, min_precision, stable=False, min_n=5):
    """Threshold on the accept score for highlighting the first candidate, from the calibration identities `idx`.
    Precision counts every highlighted decision; an unknown cat or a wrong first candidate is an error.
      stable=False  the lowest threshold whose highlighted set reaches `min_precision`
      stable=True   the lowest threshold such that the highlighted set reaches `min_precision` there AND at every
                    stricter threshold that highlights at least `min_n` decisions (no reliance on one lucky stretch)
    Nothing is highlighted (infinity) when no threshold qualifies."""
    z = z_acc[idx][gate_open]; y = y_acc[idx][gate_open]
    order = np.argsort(-z)
    z, y = z[order], y[order]
    best = float("inf")
    correct = np.cumsum(y); n = np.arange(1, len(z) + 1)
    prec = correct / n
    for i in range(len(z)):
        if i + 1 < len(z) and z[i + 1] == z[i]:
            continue                      # a threshold cannot separate tied scores
        if prec[i] >= min_precision:
            best = float(z[i])
        elif stable and n[i] >= min_n:
            break
    return best


def calibrate_gate(z_show, s1, known, idx, budget, floor_mult=None):
    """Gate thresholds from the calibration identities `idx`.
    floor_mult None → the gate is the show score alone.
    floor_mult k    → the gate ALSO needs the best similarity to reach a floor, set where k × budget of the unknown
                      queries pass; the show-score threshold is then set so that both together stay within the budget.
    The similarity floor is what keeps the gate honest in a small gallery, where leads over the runner-up are large
    for every photograph (see e05-gallery-size)."""
    u = ~known[idx]
    floor = float("-inf") if floor_mult is None else budget_threshold(s1[idx][u], min(1.0, budget * floor_mult))
    passing = np.sort(z_show[idx][u][s1[idx][u] >= floor])[::-1]
    allowed = int(np.floor(budget * u.sum() + 1e-9))
    thr = float(passing[allowed] + 1e-9) if allowed < len(passing) else float("-inf")
    return floor, thr


def mc_gate(A, F, y_show, y_acc, names_show, names_acc, budget, min_precision=0.95, C=1.0, repeats=60, seed=20261225, floor_mult=None, stable=False):
    """Counts summed over the test parts of `repeats` random identity splits 50/25/25."""
    g = np.random.default_rng(seed)
    total = {}
    for _ in range(repeats):
        a, b, c = split_groups(A, g, [0.5, 0.25, 0.25])
        zs = score(fit(F, names_show, y_show, a, C), F); za = score(fit(F, names_acc, y_acc, a, C), F)
        floor, thr = calibrate_gate(zs, F["s1"], A.known, b, budget, floor_mult)
        gate = (zs >= thr) & (F["s1"] >= floor)
        t_acc = accept_threshold(za, y_acc, b, gate[b], min_precision, stable)
        total = add_counts(total, counts_from_masks(A, c, *gate_masks(A, c, gate, za >= t_acc, floor)))
    return total


def oof_decisions(A, F, y_show, y_acc, names_show, names_acc, budget, min_precision, floor_mult, C=1.0, folds=5, seed=20261229):
    """Out-of-fold decisions for every development query: for each fold, coefficients from three other folds and
    thresholds from the remaining one. → (gate open [n] bool, highlighted [n] bool, show score, accept score)"""
    g = np.random.default_rng(seed)
    parts = split_groups(A, g, [1 / folds] * folds)
    gate = np.zeros(A.n, bool); hl = np.zeros(A.n, bool); zs_all = np.zeros(A.n); za_all = np.zeros(A.n)
    for i in range(folds):
        test, cal = parts[i], parts[(i + 1) % folds]
        train = np.concatenate([parts[j] for j in range(folds) if j not in (i, (i + 1) % folds)])
        zs = score(fit(F, names_show, y_show, train, C), F); za = score(fit(F, names_acc, y_acc, train, C), F)
        floor, thr = calibrate_gate(zs, F["s1"], A.known, cal, budget, floor_mult)
        open_ = (zs >= thr) & (F["s1"] >= floor)
        t_acc = accept_threshold(za, y_acc, cal, open_[cal], min_precision)
        gate[test] = open_[test]; hl[test] = (open_ & (za >= t_acc))[test]; zs_all[test] = zs[test]; za_all[test] = za[test]
    return gate, hl, zs_all, za_all
