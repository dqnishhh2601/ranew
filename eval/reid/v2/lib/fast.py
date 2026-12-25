"""Vectorised decisions and counts for threshold searches and resampling (same definitions as core.count/rates)."""
import numpy as np
from core import COUNT_KEYS, rates

GRID = np.round(np.arange(-0.2, 1.0001, 0.005), 3)
MARGINS = [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.1]


class Arr:
    """Top-3 scores, true rank and identity groups of a list of core.Scored, as arrays."""

    def __init__(self, scored):
        n = len(scored)
        self.n = n
        self.s = np.full((n, 3), -9.0)
        self.tr = np.full(n, 99, dtype=int)
        self.known = np.zeros(n, dtype=bool)
        self.group = []
        for i, sc in enumerate(scored):
            for j, (_, v, _) in enumerate(sc.ranked[:3]):
                self.s[i, j] = v
            self.tr[i] = sc.true_rank() or 99
            self.known[i] = sc.known
            self.group.append((sc.pool, sc.identity, sc.known))
        self.s_true = np.where(self.tr <= 3, self.s[np.arange(n), np.clip(self.tr - 1, 0, 2)], -9.0)
        gid = {}
        self.g = np.asarray([gid.setdefault(g, len(gid)) for g in self.group])
        self.g_known = np.asarray([k for (_, _, k) in gid.keys()])
        self.n_groups = len(gid)

    def members(self, group_ids):
        """Row indices of the given identity groups (with multiplicity, for bootstrap resamples)."""
        if not hasattr(self, "_rows"):
            self._rows = [np.flatnonzero(self.g == k) for k in range(self.n_groups)]
        return np.concatenate([self._rows[k] for k in group_ids]) if len(group_ids) else np.asarray([], dtype=int)


def counts_from_masks(A, idx, shown_any, shown_true, shown_top1_true, accepted, n_shown=None):
    k = A.known[idx]; tr = A.tr[idx]
    c = dict.fromkeys(COUNT_KEYS, 0)
    c["known"] = int(k.sum()); c["unknown"] = int((~k).sum())
    c["raw_top1"] = int((k & (tr == 1)).sum()); c["raw_top3"] = int((k & (tr <= 3)).sum())
    c["shown_true"] = int((k & shown_true).sum()); c["shown_top1_true"] = int((k & shown_top1_true).sum())
    c["known_nothing_shown"] = int((k & ~shown_any).sum()); c["known_wrong_only"] = int((k & shown_any & ~shown_true).sum())
    c["accepted_known"] = int((k & accepted).sum()); c["accepted_known_correct"] = int((k & accepted & (tr == 1)).sum())
    c["unknown_any_suggestion"] = int((~k & shown_any).sum()); c["accepted_unknown"] = int((~k & accepted).sum())
    c["queries_shown_any"] = int(shown_any.sum())
    c["candidates_shown_total"] = int(n_shown.sum()) if n_shown is not None else 0
    return c


def fixed_masks(A, idx, floor, strong, margin):
    """The shipped rule: show each of the first three cats whose score reaches the floor; accept the first when it
    reaches `strong` and leads the second SHOWN cat by `margin`."""
    s = A.s[idx]
    shown_any = s[:, 0] >= floor
    shown_true = A.s_true[idx] >= floor
    accepted = shown_any & (s[:, 0] >= strong) & ((s[:, 1] < floor) | (s[:, 0] - s[:, 1] >= margin))
    return shown_any, shown_true, shown_true & (A.tr[idx] == 1), accepted, (s >= floor).sum(1)


def gate_masks(A, idx, show, highlight, floor=float("-inf")):
    """Gate-and-shortlist rule: when the gate opens, each of the first three cats whose own score reaches the
    similarity floor is shown as a possible candidate (the first always does: the gate requires it); the first is
    highlighted only when `highlight` is also true."""
    shown_any = show[idx] if len(show) == A.n else show
    hl = highlight[idx] if len(highlight) == A.n else highlight
    shown_true = shown_any & (A.tr[idx] <= 3) & (A.s_true[idx] >= floor)
    n_shown = np.where(shown_any, ((A.s[idx] > -8) & (A.s[idx] >= floor)).sum(1), 0)
    return shown_any, shown_true, shown_any & (A.tr[idx] == 1), shown_any & hl, n_shown


def counts_fixed(A, idx, floor, strong, margin):
    return counts_from_masks(A, idx, *fixed_masks(A, idx, floor, strong, margin))


def floor_for_budget(A, idx, budget):
    """Smallest grid floor at which no more than `budget` of the unknown queries are shown anything."""
    u = A.s[idx][~A.known[idx], 0]
    for f in GRID:
        if (u >= f).mean() <= budget + 1e-12:
            return float(f)
    return float(GRID[-1])


def choose_fixed(A, idx, budget, min_precision):
    """Round-1 protocol with the unknown budget as a parameter: the floor by budget, then the (strong, margin) pair
    with the largest accepted-known coverage whose precision over ALL accepted decisions (unknown cats included)
    is at least `min_precision`; ties go to the stricter pair; when no pair qualifies, nothing is ever accepted."""
    floor = floor_for_budget(A, idx, budget)
    best = None
    for strong in GRID[GRID >= floor]:
        for margin in MARGINS:
            c = counts_fixed(A, idx, floor, float(strong), margin)
            acc = c["accepted_known"] + c["accepted_unknown"]
            if not acc or c["accepted_known_correct"] / acc < min_precision:
                continue
            key = (c["accepted_known"], float(strong), margin)
            if best is None or key > best[0]:
                best = (key, float(strong), margin)
    return (floor, best[1], best[2]) if best else (floor, 9.0, 0.1)


def add_counts(a, b):
    return {k: a.get(k, 0) + b[k] for k in b}


def split_groups(A, rng_, fractions):
    """Random partition of identity groups into parts of the given fractions, known and unknown identities separately."""
    parts = [[] for _ in fractions]
    for flag in (True, False):
        ids = np.flatnonzero(A.g_known == flag)
        ids = ids[rng_.permutation(len(ids))]
        cuts = np.round(np.cumsum(fractions) * len(ids)).astype(int)
        start = 0
        for p, c in zip(parts, cuts):
            p += list(ids[start:c]); start = c
    return [A.members(p) for p in parts]


# ───────── resampling helpers used by every experiment script ─────────

def budget_threshold(u_scores, budget):
    """Continuous version of floor_for_budget: the smallest threshold at which no more than `budget` of the unknown
    scores are at or above it."""
    u = np.sort(np.asarray(u_scores))[::-1]
    k = int(np.floor(budget * len(u) + 1e-9))
    return float(u[k] + 1e-9) if k < len(u) else float("-inf")


def recall_at_budget(A, idx, budget, rule="fixed", gate=None):
    """True known suggestions / known at the threshold that keeps unknown false suggestions within the budget on the
    SAME queries (an in-sample operating point: use it for paired comparisons and curves, not as a deployable number).
    rule 'fixed' — the cat itself must reach the threshold;  rule 'gate' — the best score (or `gate`, any per-query
    number) must reach it and the cat must be among the first three."""
    k = A.known[idx]
    g = (A.s[idx, 0] if gate is None else gate[idx])
    thr = budget_threshold(g[~k], budget)
    if rule == "fixed":
        hit = (A.s_true[idx] >= thr) & k
    else:
        hit = (g >= thr) & (A.tr[idx] <= 3) & k
    return float(hit.sum() / max(1, k.sum())), thr, int(hit.sum())


def resample_groups(A, g):
    ks = np.flatnonzero(A.g_known); us = np.flatnonzero(~A.g_known)
    pick = np.concatenate([ks[g.integers(0, len(ks), len(ks))], us[g.integers(0, len(us), len(us))]]) if len(us) else ks[g.integers(0, len(ks), len(ks))]
    return A.members(pick)


def paired(A, B_, budget, B=2000, seed=20261226, gate_a=None, gate_b=None, rule_a="fixed", rule_b="fixed"):
    """Paired bootstrap over identities of (b − a) for raw top-1, raw top-3 and recall at the unknown budget.
    A and B_ must hold the same queries in the same order."""
    assert A.n == B_.n and (A.g == B_.g).all()
    g = np.random.default_rng(seed)
    d = {"raw_top1": [], "raw_top3": [], "recall_at_budget": []}
    for _ in range(B):
        idx = resample_groups(A, g)
        k = A.known[idx]; nk = max(1, k.sum())
        d["raw_top1"].append(((B_.tr[idx] == 1) & k).sum() / nk - ((A.tr[idx] == 1) & k).sum() / nk)
        d["raw_top3"].append(((B_.tr[idx] <= 3) & k).sum() / nk - ((A.tr[idx] <= 3) & k).sum() / nk)
        d["recall_at_budget"].append(recall_at_budget(B_, idx, budget, rule_b, gate_b)[0] - recall_at_budget(A, idx, budget, rule_a, gate_a)[0])
    out = {}
    for k_, v in d.items():
        v = np.asarray(v)
        out[k_] = {"ci95": [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4)], "share_better": round(float((v > 0).mean()), 4), "share_worse": round(float((v < 0).mean()), 4)}
    return out


def interval(A, fn, B=2000, seed=20261225):
    """Percentile interval over identity resamples of any statistic fn(idx) → float or None."""
    g = np.random.default_rng(seed)
    v = [fn(resample_groups(A, g)) for _ in range(B)]
    undefined = sum(x is None for x in v)
    v = np.asarray([x for x in v if x is not None], dtype=float)
    if len(v) < B / 2:
        return None
    return [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4)] + ([round(undefined / B, 3)] if undefined else [])


# ───────── masks → rates, with identity bootstrap (used for the finalist on development and on the holdout) ─────────

def masks_counts(A, masks, idx=None):
    idx = np.arange(A.n) if idx is None else idx
    return counts_from_masks(A, idx, *[m[idx] for m in masks])


def boot_masks(A, masks, B=2000, seed=20261225):
    """95% percentile intervals over identity resamples for every rate; a rate that is undefined in a resample
    (nothing accepted) is left out of its interval and the share of such resamples is reported as the third number."""
    g = np.random.default_rng(seed)
    draws = [rates(masks_counts(A, masks, resample_groups(A, g))) for _ in range(B)]
    out = {}
    for k in draws[0]:
        v = np.asarray([d[k] for d in draws if d[k] is not None], dtype=float)
        out[k] = None if len(v) < B / 2 else [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4), round(1 - len(v) / B, 3)]
    return out


def paired_masks(A, masks_a, B_, masks_b, B=4000, seed=20261226):
    """(b − a) for every rate over the same identity resamples. A and B_ hold the same queries in the same order."""
    assert A.n == B_.n and (A.g == B_.g).all()
    g = np.random.default_rng(seed)
    diffs = {}
    for _ in range(B):
        idx = resample_groups(A, g)
        ra, rb = rates(masks_counts(A, masks_a, idx)), rates(masks_counts(B_, masks_b, idx))
        for k in ra:
            if ra[k] is not None and rb[k] is not None:
                diffs.setdefault(k, []).append(rb[k] - ra[k])
    out = {}
    for k, v in diffs.items():
        v = np.asarray(v)
        out[k] = {"ci95": [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4)], "share_of_resamples_b_higher": round(float((v > 0).mean()), 4), "share_b_lower": round(float((v < 0).mean()), 4), "share_equal": round(float((v == 0).mean()), 4), "resamples_defined": int(len(v))}
    return out


def matched_recall(known, tr, gate, hit_ok, idx, budget):
    """True known suggestions / known at the gate threshold that lets at most `budget` of the unknown queries of the
    SAME sample through. `gate`: per-query number that must reach the threshold; −infinity means "can never be shown"
    (below a similarity floor that stays in force, or refused by the quality rule). `hit_ok`: the right cat would be
    among the shown candidates if the gate opened.
    When fewer unknown queries are eligible than the budget allows, the threshold falls to −infinity and every
    ELIGIBLE query passes; ineligible ones still do not. (The first holdout run compared with −infinity directly, so
    ineligible queries passed too; see report.md, "one correction after the run".)"""
    k = known[idx]; g = gate[idx]
    thr = budget_threshold(g[~k], budget)
    passed = np.isfinite(g) & (g >= thr)
    hit = k & passed & hit_ok[idx]
    return float(hit.sum() / max(1, k.sum())), int(hit.sum()), float(passed[~k].mean()) if (~k).any() else 0.0
