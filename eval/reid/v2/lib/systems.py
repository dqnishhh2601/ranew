"""Build a 'system' (representation + gallery rule + aggregation) on the pooled development queries.
Each development half is scored against its own gallery; the two halves are then pooled (148 known, 186 unknown queries)."""
import os, pickle
import numpy as np
from core import Pool, score_queries, select_refs
from head import apply_to_dict, fit_head, training_set

HALVES = ["dev", "final"]
_pools = {}
# The head used by every "head" row unless a row says otherwise. m = 64 was chosen on development data (e01: the
# rows H-head-m32 … H-head-full): attenuating the 64 strongest within-identity directions ranks as well as the full
# 384-direction whitening and needs a sixth of the stored numbers.
HEAD = {"lam": 1.0, "m": 64}


def pool(name):
    if name not in _pools:
        _pools[name] = Pool(name)
    return _pools[name]


_vec_cache = {}


def vectors(name, enc, view, head=None, feature=None, head_fit_on=None):
    """Vectors of one half. With a head, the head is fitted on `head_fit_on` (default: the OTHER development half)."""
    key = (name, enc, view, feature, None if head is None else (head["lam"], head["m"]), tuple(head_fit_on or ()))
    if key in _vec_cache:
        return _vec_cache[key]
    if "+" in view or "|" in view:
        out = composite(name, enc, view, head, feature, head_fit_on)
        _vec_cache[key] = out
        return out
    raw = pool(name).vectors(enc, view, feature)
    if head is None:
        _vec_cache[key] = raw
        return raw
    fit_on = head_fit_on or [h for h in HALVES if h != name]
    X, y = [], []
    for h in fit_on:
        Xh, yh = training_set(pool(h), pool(h).vectors(enc, view, feature))
        X.append(Xh); y.append(yh)
    hd = fit_head(np.concatenate(X), np.concatenate(y), head["lam"], head["m"])
    out = apply_to_dict(hd, raw)
    _vec_cache[key] = out
    return out


def composite(name, enc, view, head, feature, head_fit_on):
    """'a+b' — both views, concatenated (the cosine of the result is the mean of the two views' cosines);
       'a|b' — view a where the photograph has it, otherwise view b (the face crop falls back to the cat crop)."""
    if "+" in view:
        parts = [vectors(name, enc, v, head, feature, head_fit_on) for v in view.split("+")]
        keys = set(parts[0]).intersection(*parts[1:])
        return {k: (np.concatenate([p[k] for p in parts]) / np.sqrt(len(parts))).astype(np.float32) for k in keys}
    a, b = [vectors(name, enc, v, head, feature, head_fit_on) for v in view.split("|")]
    return {k: a.get(k, b[k]) for k in b}


def build(enc="dinov2-small.fp32", view="crop", head=None, select="session", cap=3, agg="max", feature=None, halves=HALVES, queries=None):
    """→ (pooled list of core.Scored, dict half → admitted references)"""
    scored, galleries = [], {}
    for h in halves:
        P = pool(h)
        v = vectors(h, enc, view, head, feature)
        refs = [r for r in select_refs(P, select, cap, v) if r["key"] in v]
        galleries[h] = refs
        qs = [q for q in (queries[h] if queries else P.queries) if q["key"] in v]
        scored += score_queries(P, refs, v, how=agg, queries=qs)
    return scored, galleries
