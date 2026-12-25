"""Core of the v2 analysis: loading cached vectors, building galleries, scoring, features, decisions and metrics.

Conventions
  • A *pool* is "dev" or "final" (the two halves of the DEVELOPMENT pool) or "holdout".
  • A photograph is named by its dataset-relative key "<identity>/<file>".
  • All similarities are cosines of unit vectors. Nothing here is a probability.
"""
import json, math, os
import numpy as np
from pyenv import V2WORK, WORK, manifest_path, read_json

# ───────────────────────── data ─────────────────────────

class Pool:
    def __init__(self, name):
        self.name = name
        m = read_json(manifest_path(name))
        self.items = m["items"]
        self.refs = [i for i in self.items if i["role"] == "reference"]
        self.known = [i for i in self.items if i["role"] == "query"]
        self.unknown = [i for i in self.items if i["role"] == "unknown_query"]
        self.queries = self.known + self.unknown
        self.identities = {i["id"]: i for i in m["identities"]}
        self.gallery_ids = sorted({r["identity"] for r in self.refs})
        self.prep = read_json(os.path.join(WORK, "prep", name, "index.json"))
        qp = os.path.join(V2WORK, "quality", f"{name}.json")
        self.quality = read_json(qp) if os.path.exists(qp) else {}
        fp = os.path.join(V2WORK, "face", name, "index.json")
        self.face = read_json(fp)["items"] if os.path.exists(fp) else {}
        self._vec = {}

    def vectors(self, encoder="dinov2-small.fp32", view="crop", feature=None):
        """dict key → unit vector (np.float32), or absent when the photograph has no such view (face)."""
        k = (encoder, view, feature)
        if k in self._vec:
            return self._vec[k]
        out = {}
        new = os.path.join(V2WORK, "emb", self.name, f"{encoder}.{view}.json")
        old = os.path.join(WORK, "emb", self.name, f"{encoder}.json")
        if os.path.exists(new):
            for key, e in read_json(new).items():
                if e is None:
                    continue
                f = feature or ("cls" if "cls" in e["v"] else next(iter(e["v"])))
                out[key] = np.asarray(e["v"][f], dtype=np.float32)
        elif view in ("crop", "full") and os.path.exists(old):
            for key, e in read_json(old).items():
                f = feature or ("cls" if "cls" in e[view] else next(iter(e[view])))
                out[key] = np.asarray(e[view][f], dtype=np.float32)
        else:
            raise FileNotFoundError(f"no cached vectors for {self.name}/{encoder}/{view}")
        for key in out:
            n = np.linalg.norm(out[key])
            out[key] = out[key] / (n or 1.0)
        self._vec[k] = out
        return out


def rng(seed):
    return np.random.default_rng(seed)

# ───────────────────────── B2: which references ─────────────────────────

def select_refs(pool, method, cap, vec=None, seed=20261225):
    """Choose at most `cap` references per identity from its reference pool (at most 8 photographs).
    session  — the first evaluation's order: in turn from different capture sessions (needs session labels)
    first    — the first `cap` by file name: the nearest stand-in for the app's "oldest approved references"
    random   — seeded random
    diverse  — farthest-point choice on the reference vectors themselves (needs no label): start with the photograph
               most similar to the others, then repeatedly add the one least similar to those already chosen
    all      — every pooled reference
    """
    by = {}
    for r in pool.refs:
        by.setdefault(r["identity"], []).append(r)
    out = []
    for ident in sorted(by):
        refs = by[ident]
        if method == "all" or len(refs) <= cap:
            if method == "first":
                refs = sorted(refs, key=lambda r: r["key"])
            out += refs[:cap] if method != "all" else refs
            continue
        if method == "session":
            out += sorted(refs, key=lambda r: r.get("order", 0))[:cap]
        elif method == "first":
            out += sorted(refs, key=lambda r: r["key"])[:cap]
        elif method == "random":
            g = rng(seed + int(ident))
            out += [refs[i] for i in g.permutation(len(refs))[:cap]]
        elif method == "diverse":
            refs = sorted(refs, key=lambda r: r["key"])
            V = np.stack([vec[r["key"]] for r in refs])
            S = V @ V.T
            chosen = [int(np.argmax(S.sum(1)))]
            while len(chosen) < cap:
                rest = [i for i in range(len(refs)) if i not in chosen]
                chosen.append(min(rest, key=lambda i: (S[i, chosen].max(), i)))
            out += [refs[i] for i in chosen]
        else:
            raise ValueError(method)
    return out

# ───────────────────────── scoring ─────────────────────────

def score_matrix(q_items, refs, qvec, rvec):
    Q = np.stack([qvec[q["key"]] for q in q_items])
    R = np.stack([rvec[r["key"]] for r in refs])
    return Q @ R.T  # [queries × references]


def aggregate(sim_row, ref_ids, how="max"):
    """Per-identity score from one query's similarities to the admitted references.
    max   — nearest reference (shipped)
    top2  — mean of the best two references (the single one when an identity has only one)
    Returns dict identity → (score, index of its best reference, sorted sims descending)."""
    by = {}
    for j, ident in enumerate(ref_ids):
        by.setdefault(ident, []).append(j)
    out = {}
    for ident, js in by.items():
        s = sim_row[js]
        order = np.argsort(-s)
        ss = s[order]
        score = float(ss[0]) if how == "max" or len(ss) == 1 else float(ss[:2].mean())
        out[ident] = (score, js[int(order[0])], ss)
    return out


def rank(agg):
    """Best-first identities; ties by identity id (as src/lib/identify.ts)."""
    return sorted(agg.items(), key=lambda kv: (-kv[1][0], kv[0]))


class Scored:
    """Everything one query needs downstream."""
    __slots__ = ("key", "identity", "known", "ranked", "feat", "pool", "session")

    def __init__(self, q, pool_name, ranked, feat):
        self.key, self.identity, self.known = q["key"], q["identity"], q["role"] == "query"
        self.session = q.get("session")
        self.pool = pool_name
        self.ranked = ranked  # list of (identity, score, best reference key)
        self.feat = feat

    def true_rank(self):
        for i, (ident, _, _) in enumerate(self.ranked):
            if ident == self.identity:
                return i + 1
        return None


def score_queries(pool, refs, qvec, rvec=None, how="max", queries=None, sim_override=None, top=10):
    """Rank every query of the pool against the admitted references and compute the decision features."""
    rvec = rvec or qvec
    queries = queries if queries is not None else pool.queries
    ref_ids = [r["identity"] for r in refs]
    S = sim_override if sim_override is not None else score_matrix(queries, refs, qvec, rvec)
    out = []
    for qi, q in enumerate(queries):
        agg = aggregate(S[qi], ref_ids, how)
        rk = rank(agg)
        s = [x[1][0] for x in rk]
        top_ident = rk[0][0]
        ss = agg[top_ident][2]
        others = np.asarray(s[1:]) if len(s) > 1 else np.asarray([0.0])
        s2 = s[1] if len(s) > 1 else 0.0
        feat = {
            "s1": s[0], "s2": s2, "s3": s[2] if len(s) > 2 else 0.0,
            "margin": s[0] - s2,
            # agreement across the top identity's reference views
            "n_refs_top": len(ss),
            "top2mean": float(ss[:2].mean()),
            "second_ref": float(ss[1]) if len(ss) > 1 else float("nan"),
            "views_beating_runner_up": float((ss > s2).mean()),
            # how far the best score stands out from this query's own scores for the other gallery cats
            "z1": float((s[0] - others.mean()) / (others.std() + 1e-6)) if len(others) > 2 else float("nan"),
            "cohort_mean": float(others.mean()),
        }
        out.append(Scored(q, pool.name, [(i, v[0], refs[v[1]]["key"]) for i, v in rk[:top]], feat))
    return out

# ───────────────────────── decisions and metrics ─────────────────────────

def decide_fixed(sc, floor, strong, margin, max_candidates=3):
    """src/lib/identify.ts rankCandidates(): show identities at or above the floor (at most three); the first is
    'closer' (accepted) when at or above strong and clear of the second SHOWN one by margin."""
    shown = [(i, s) for i, s, _ in sc.ranked if s >= floor][:max_candidates]
    accepted = bool(shown) and shown[0][1] >= strong and (len(shown) == 1 or shown[0][1] - shown[1][1] >= margin)
    return [i for i, _ in shown], accepted


COUNT_KEYS = ["known", "unknown", "raw_top1", "raw_top3", "shown_true", "shown_top1_true", "known_nothing_shown", "known_wrong_only",
              "accepted_known", "accepted_known_correct", "unknown_any_suggestion", "accepted_unknown", "candidates_shown_total", "queries_shown_any"]


def count(scored, decisions):
    """decisions: list of (shown identity list, accepted flag) aligned with scored."""
    c = dict.fromkeys(COUNT_KEYS, 0)
    for sc, (shown, acc) in zip(scored, decisions):
        if shown:
            c["queries_shown_any"] += 1
            c["candidates_shown_total"] += len(shown)
        if sc.known:
            c["known"] += 1
            tr = sc.true_rank()
            if tr == 1: c["raw_top1"] += 1
            if tr is not None and tr <= 3: c["raw_top3"] += 1
            hit = sc.identity in shown
            if hit: c["shown_true"] += 1
            if shown and shown[0] == sc.identity: c["shown_top1_true"] += 1
            if not shown: c["known_nothing_shown"] += 1
            elif not hit: c["known_wrong_only"] += 1
            if acc:
                c["accepted_known"] += 1
                if shown[0] == sc.identity: c["accepted_known_correct"] += 1
        else:
            c["unknown"] += 1
            if shown: c["unknown_any_suggestion"] += 1
            if acc: c["accepted_unknown"] += 1
    return c


def rates(c):
    d = lambda a, b: (a / b) if b else None
    acc_all = c["accepted_known"] + c["accepted_unknown"]
    return {
        "raw_top1": d(c["raw_top1"], c["known"]), "raw_top3": d(c["raw_top3"], c["known"]),
        # project target 1: true known suggestions after rejection / all known (>= 0.80)
        "known_true_suggestion_rate": d(c["shown_true"], c["known"]),
        # project target 2: unknown queries shown any suggestion / all unknown (<= 0.10)
        "unknown_false_suggestion_rate": d(c["unknown_any_suggestion"], c["unknown"]),
        # project target 3: accepted top-1 correct / ALL accepted top-1 decisions, unknowns included (>= 0.90); None = undefined (nothing accepted)
        "accepted_top1_precision": d(c["accepted_known_correct"], acc_all),
        "accepted_top1_precision_known_only": d(c["accepted_known_correct"], c["accepted_known"]),
        # project target 4: accepted known / all known (>= 0.60)
        "accepted_known_coverage": d(c["accepted_known"], c["known"]),
        "accepted_correct_coverage": d(c["accepted_known_correct"], c["known"]),
        "unknown_accepted_rate": d(c["accepted_unknown"], c["unknown"]),
        "mean_candidates_when_shown": d(c["candidates_shown_total"], c["queries_shown_any"]),
    }


TARGETS = {"known_true_suggestion_rate": (">=", 0.80), "unknown_false_suggestion_rate": ("<=", 0.10), "accepted_top1_precision": (">=", 0.90), "accepted_known_coverage": (">=", 0.60)}


def target_table(r):
    out = {}
    for k, (op, t) in TARGETS.items():
        v = r[k]
        out[k] = {"value": None if v is None else round(v, 4), "target": f"{op} {t}", "met": None if v is None else bool(v >= t if op == ">=" else v <= t)}
    return out


def bootstrap(scored, decisions, B=2000, seed=20261225, keys=None):
    """Percentile bootstrap over IDENTITIES (known and unknown identities resampled separately, each with all its queries)."""
    groups = {True: {}, False: {}}
    for i, sc in enumerate(scored):
        groups[sc.known].setdefault((sc.pool, sc.identity), []).append(i)
    K, U = list(groups[True].values()), list(groups[False].values())
    g = rng(seed)
    draws = []
    for _ in range(B):
        idx = []
        if K:
            for j in g.integers(0, len(K), len(K)): idx += K[j]
        if U:
            for j in g.integers(0, len(U), len(U)): idx += U[j]
        draws.append(rates(count([scored[i] for i in idx], [decisions[i] for i in idx])))
    out = {}
    for k in (keys or draws[0].keys()):
        v = sorted(x[k] for x in draws if x[k] is not None)
        out[k] = None if len(v) < B * 0.5 else [round(v[int(0.025 * (len(v) - 1))], 4), round(v[math.ceil(0.975 * (len(v) - 1))], 4), round(1 - len(v) / B, 3)]
    return out


def paired_bootstrap(scored, dec_a, dec_b, B=4000, seed=20261226):
    """Paired difference (b − a) in each rate, resampling identities; both systems see the same resample."""
    groups = {True: {}, False: {}}
    for i, sc in enumerate(scored):
        groups[sc.known].setdefault((sc.pool, sc.identity), []).append(i)
    K, U = list(groups[True].values()), list(groups[False].values())
    g = rng(seed)
    diffs = {}
    for _ in range(B):
        idx = []
        for j in g.integers(0, len(K), len(K)): idx += K[j]
        for j in g.integers(0, len(U), len(U)): idx += U[j]
        ra = rates(count([scored[i] for i in idx], [dec_a[i] for i in idx]))
        rb = rates(count([scored[i] for i in idx], [dec_b[i] for i in idx]))
        for k in ra:
            if ra[k] is not None and rb[k] is not None:
                diffs.setdefault(k, []).append(rb[k] - ra[k])
    out = {}
    for k, v in diffs.items():
        v = np.sort(np.asarray(v))
        out[k] = {"ci95": [round(float(np.quantile(v, 0.025)), 4), round(float(np.quantile(v, 0.975)), 4)], "share_of_resamples_b_better": round(float((v > 0).mean()), 4), "share_b_worse": round(float((v < 0).mean()), 4), "resamples_defined": int(len(v))}
    return out


def auroc(pos, neg):
    pos, neg = np.asarray(pos, dtype=float), np.asarray(neg, dtype=float)
    if not len(pos) or not len(neg):
        return None
    allv = np.concatenate([pos, neg])
    order = allv.argsort(kind="mergesort")
    ranks = np.empty(len(allv)); ranks[order] = np.arange(1, len(allv) + 1)
    # average ranks for ties
    sv = allv[order]
    i = 0
    while i < len(sv):
        j = i
        while j + 1 < len(sv) and sv[j + 1] == sv[i]: j += 1
        if j > i: ranks[order[i:j + 1]] = (i + j) / 2 + 1
        i = j + 1
    return float((ranks[:len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def r4(x):
    return None if x is None else (round(float(x), 4) if isinstance(x, (float, np.floating)) else x)


def rounded(d):
    return {k: r4(v) for k, v in d.items()}
