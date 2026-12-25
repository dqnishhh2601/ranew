"""A small supervised linear head for the frozen encoder ("nuisance attenuation").

What it is: from labelled development photographs (identity folders only, no session label), estimate the
within-identity covariance Sw of the encoder's vectors: the directions in which photographs of ONE cat differ
from each other (pose, crop, lighting). Keep the m strongest of those directions V (m × d) and shrink each
vector along them:   y = (x − mean) − Σ_i (1 − g_i) · ((x − mean)·v_i) · v_i ,   then L2-normalise,
with gains g_i = sqrt(λ·t / (w_i + λ·t)), w_i the direction's within-identity variance and t the mean variance.
With m = d this is exactly within-class whitening (WCCN) with shrinkage λ; with m < d the remaining directions
are left untouched. Stored size: one mean vector (d numbers), m direction vectors and m gains.

What it is not: a new encoder, a per-photograph vector, or anything fitted on the photographs it is evaluated on.
In development experiments it is always CROSS-FITTED: the half being scored never contributed to the fit.
"""
import numpy as np


def fit_head(X, y, lam=1.0, m=None):
    """X: [n × d] unit vectors, y: identity labels. Returns dict(mean, V [m × d], gain [m], meta)."""
    X = np.asarray(X, dtype=np.float64)
    y = np.asarray(y)
    mean = X.mean(0)
    Xc = X - mean
    d = X.shape[1]
    Sw = np.zeros((d, d)); n = 0; classes = 0
    for c in np.unique(y):
        xc = Xc[y == c]
        if len(xc) < 2:
            continue
        dc = xc - xc.mean(0)
        Sw += dc.T @ dc; n += len(xc); classes += 1
    Sw /= max(1, n)
    t = np.trace(Sw) / d
    w, V = np.linalg.eigh(Sw)
    order = np.argsort(-w)
    w, V = w[order], V[:, order]
    m = d if m is None else min(m, d)
    gain = np.sqrt(lam * t / (w[:m] + lam * t))
    return {"mean": mean.astype(np.float32), "V": V[:, :m].T.astype(np.float32), "gain": gain.astype(np.float32),
            "meta": {"lam": lam, "m": int(m), "dims": int(d), "photographs": int(len(X)), "photographs_in_identities_with_2_or_more": int(n), "identities_with_2_or_more": int(classes), "identities": int(len(np.unique(y))), "mean_within_identity_variance": float(t)}}


def apply_head(head, x):
    """x: [d] or [n × d]. Returns unit vector(s)."""
    x = np.atleast_2d(np.asarray(x, dtype=np.float32)) - head["mean"]
    p = x @ head["V"].T                       # [n × m] coordinates along the nuisance directions
    y = x - (p * (1.0 - head["gain"])) @ head["V"]
    y /= (np.linalg.norm(y, axis=1, keepdims=True) + 1e-9)
    return y


def apply_to_dict(head, vec):
    keys = list(vec.keys())
    Y = apply_head(head, np.stack([vec[k] for k in keys]))
    return {k: Y[i] for i, k in enumerate(keys)}


def training_set(pool, vec):
    """Every manifest photograph of a development half that has a vector, with its identity label."""
    X, y = [], []
    for it in pool.items:
        if it["key"] in vec:
            X.append(vec[it["key"]]); y.append(f"{pool.name}:{it['identity']}")
    return np.stack(X), np.asarray(y)


def head_to_json(head, source):
    r = lambda a: [[round(float(v), 5) for v in row] for row in np.atleast_2d(a)]
    return {"kind": "nuisance-attenuation head (within-identity directions shrunk; see eval/reid/v2/lib/head.py)", "source": source, **head["meta"],
            "mean": r(head["mean"])[0], "gain": r(head["gain"])[0], "directions": r(head["V"])}


def head_from_json(j):
    return {"mean": np.asarray(j["mean"], dtype=np.float32), "V": np.asarray(j["directions"], dtype=np.float32), "gain": np.asarray(j["gain"], dtype=np.float32), "meta": {k: j[k] for k in ("lam", "m", "dims") if k in j}}
