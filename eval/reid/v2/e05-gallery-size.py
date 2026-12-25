"""Gallery size: 6 identities (the guest demo), 20, 50, the full development gallery of each half, and a stress
gallery of all 171 development identities.

  python eval/reid/v2/e05-gallery-size.py   → docs/evidence/reid-v2/parts/e05-gallery-size.json

Small galleries: 300 random draws per half of N enrolled identities (cats that have held-out queries); the known
queries are those cats' queries, the unknown queries are all unknown-only queries of that half. Thresholds are NOT
re-tuned per size: each system keeps the thresholds it has at the full gallery, which is what the app would do.
Stress: both halves' galleries merged (identities are disjoint), baseline representation only: the cross-fitted head
of one half was fitted on the other half's photographs, so a merged gallery would mix seen and unseen cats.
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, write_json
from core import select_refs
from fast import budget_threshold
from decision import calibrate_gate, fit, score
from systems import HALVES, pool, vectors, HEAD

BUDGET = 14 / 186
SHIPPED_FLOOR = 0.815
t0 = time.time()


def matrices(h, head, select="session"):
    P = pool(h); v = vectors(h, "dinov2-small.fp32", "crop", head)
    refs = select_refs(P, select, 3, v)
    ids = sorted({r["identity"] for r in refs}); col = {c: j for j, c in enumerate(ids)}
    R = np.stack([v[r["key"]] for r in refs]); rid = np.asarray([col[r["identity"]] for r in refs])
    def per_cat(items):
        S = np.stack([v[q["key"]] for q in items]) @ R.T
        return np.stack([S[:, rid == j].max(1) for j in range(len(ids))], axis=1)
    return ids, col, per_cat(P.known), np.asarray([col[q["identity"]] for q in P.known]), per_cat(P.unknown)


def tops(MK, true_col, MU, cols):
    """Best score, lead over the runner-up and rank of the right cat, for the sub-gallery `cols`."""
    inside = np.isin(true_col, cols)
    K = MK[inside][:, cols]; t = np.searchsorted(cols, true_col[inside]); U = MU[:, cols]
    def top(M):
        o = np.argsort(-M, axis=1); s = np.take_along_axis(M, o, 1)
        return o, s[:, 0], s[:, 0] - (s[:, 1] if M.shape[1] > 1 else 0)
    ok, s1k, mk = top(K); _, s1u, mu = top(U)
    return {"s1k": s1k, "mk": mk, "rank": (ok == t[:, None]).argmax(1) + 1, "s_true": K[np.arange(len(K)), t], "s1u": s1u, "mu": mu}


def gates(T, G):
    """Counts for every named gate. G: thresholds and model weights fixed at the full gallery."""
    z = lambda s1, m, w: w[0] * s1 + w[1] * m + w[2]
    k3, k1 = T["rank"] <= 3, T["rank"] == 1
    open_k = {"shipped_floor": None, "score_gate": T["s1k"] >= G["thr_s1"], "margin_gate": T["mk"] >= G["thr_margin"], "model_gate": z(T["s1k"], T["mk"], G["w_show"]) >= G["thr_model"]}
    open_u = {"shipped_floor": T["s1u"] >= SHIPPED_FLOOR, "score_gate": T["s1u"] >= G["thr_s1"], "margin_gate": T["mu"] >= G["thr_margin"], "model_gate": z(T["s1u"], T["mu"], G["w_show"]) >= G["thr_model"]}
    for fm, (floor, thr) in G["floored"].items():
        open_k[f"floor{fm}_model_gate"] = (T["s1k"] >= floor) & (z(T["s1k"], T["mk"], G["w_show"]) >= thr)
        open_u[f"floor{fm}_model_gate"] = (T["s1u"] >= floor) & (z(T["s1u"], T["mu"], G["w_show"]) >= thr)
    out = {"known": len(k3), "unknown": len(T["s1u"]), "top1": int(k1.sum()), "top3": int(k3.sum())}
    for name in open_u:
        out[f"{name}.true"] = int((T["s_true"] >= SHIPPED_FLOOR).sum()) if open_k[name] is None else int((open_k[name] & k3).sum())
        out[f"{name}.unknown"] = int(open_u[name].sum())
    return out


def fit_full(per_half):
    """Thresholds and the (score, margin) show model at the full gallery, pooled over halves, in-sample at the budget."""
    T = [tops(per_half[h][2], per_half[h][3], per_half[h][4], np.arange(len(per_half[h][0]))) for h in HALVES]
    cat = lambda k: np.concatenate([t[k] for t in T])
    s1 = np.concatenate([cat("s1k"), cat("s1u")]); m = np.concatenate([cat("mk"), cat("mu")])
    known = np.concatenate([np.ones(len(cat("s1k")), bool), np.zeros(len(cat("s1u")), bool)])
    y = np.concatenate([(cat("rank") <= 3).astype(int), np.zeros(len(cat("s1u")), int)])
    F = {"s1": s1, "margin": m}
    mdl = fit(F, ["s1", "margin"], y, np.arange(len(y)))
    zs = score(mdl, F); idx = np.arange(len(y))
    G = {"thr_s1": budget_threshold(cat("s1u"), BUDGET), "thr_margin": budget_threshold(cat("mu"), BUDGET), "w_show": mdl["weights"] + [mdl["bias"]],
         "thr_model": calibrate_gate(zs, s1, known, idx, BUDGET, None)[1], "floored": {fm: calibrate_gate(zs, s1, known, idx, BUDGET, fm) for fm in (2.0, 3.0)}}
    return G


out = {}
for sysname, head in (("base", None), ("head", HEAD)):
    per_half = {h: matrices(h, head) for h in HALVES}
    G = fit_full(per_half)
    sizes = {}
    for N in (6, 20, 50, "full"):
        tot = {}; g = np.random.default_rng(20261228)
        def acc(d, w=1):
            for k, v in d.items(): tot[k] = tot.get(k, 0) + v * w
        for h in HALVES:
            ids, col, MK, tc, MU = per_half[h]
            enrolled = np.unique(tc)
            if N == "full":
                acc(gates(tops(MK, tc, MU, np.arange(len(ids))), G), 300)
            else:
                others = np.setdiff1d(np.arange(len(ids)), enrolled)
                for _ in range(300):
                    n_enrolled = min(N, len(enrolled)) if N <= 6 else min(len(enrolled), max(6, round(N * len(enrolled) / len(ids))))
                    pick = g.permutation(enrolled)[:n_enrolled]
                    acc(gates(tops(MK, tc, MU, np.sort(np.concatenate([pick, g.permutation(others)[:N - n_enrolled]])).astype(int)), G))
        Gn = N if N != "full" else round(float(np.mean([len(per_half[h][0]) for h in HALVES])), 1)
        s_ = {"gallery_identities": Gn, "random_top1": round(1 / Gn, 4), "random_top3": round(min(1, 3 / Gn), 4), "raw_top1": round(tot["top1"] / tot["known"], 4), "raw_top3": round(tot["top3"] / tot["known"], 4), "known_queries_per_draw_mean": round(tot["known"] / 600, 1), "gates": {}}
        for k in tot:
            if k.endswith(".true"):
                n = k[:-5]; s_["gates"][n] = {"true_known_suggestion_rate": round(tot[k] / tot["known"], 4), "unknown_false_suggestion_rate": round(tot[n + ".unknown"] / tot["unknown"], 4)}
        sizes[str(N)] = s_
        print(f"{sysname:<5} N={str(N):<5} top1 {s_['raw_top1']:.3f} (random {s_['random_top1']:.3f}) top3 {s_['raw_top3']:.3f} | " + " | ".join(f"{n}: {v['true_known_suggestion_rate']:.2f}/{v['unknown_false_suggestion_rate']:.3f}" for n, v in s_["gates"].items()), flush=True)
    out[sysname] = {"fixed_at_full_gallery": {"best_score_threshold": round(G["thr_s1"], 4), "margin_threshold": round(G["thr_margin"], 4), "show_model_weights_score_margin_bias": [round(x, 4) for x in G["w_show"]], "model_threshold": round(G["thr_model"], 4),
                                             "floored": {str(k): [round(v[0], 4), round(v[1], 4)] for k, v in G["floored"].items()}}, "sizes": sizes, "reading": "each gate: true known suggestion rate / unknown false suggestion rate"}

# stress: merged gallery, baseline representation
ids_all, MK_all, tc_all, MU_all = [], [], [], []
vecs = {h: vectors(h, "dinov2-small.fp32", "crop") for h in HALVES}
refs = [(h, r) for h in HALVES for r in select_refs(pool(h), "session", 3, vecs[h])]
cats = sorted({f"{h}:{r['identity']}" for h, r in refs}); col = {c: j for j, c in enumerate(cats)}
R = np.stack([vecs[h][r["key"]] for h, r in refs]); rid = np.asarray([col[f"{h}:{r['identity']}"] for h, r in refs])
def per_cat(h, items):
    S = np.stack([vecs[h][q["key"]] for q in items]) @ R.T
    return np.stack([S[:, rid == j].max(1) for j in range(len(cats))], axis=1)
MK = np.concatenate([per_cat(h, pool(h).known) for h in HALVES]); MU = np.concatenate([per_cat(h, pool(h).unknown) for h in HALVES])
tc = np.asarray([col[f"{h}:{q['identity']}"] for h in HALVES for q in pool(h).known])
per_half_b = {h: matrices(h, None) for h in HALVES}
st = gates(tops(MK, tc, MU, np.arange(len(cats))), fit_full(per_half_b))
out["stress_merged_development_gallery_baseline_representation"] = {"gallery_identities": len(cats), "reference_photographs": len(refs), "random_top1": round(1 / len(cats), 4), "random_top3": round(3 / len(cats), 4), "counts": st,
    "note": "thresholds and model kept from the per-half galleries (about 85 cats); '<gate>.true' = known queries with the right cat among the suggestions, '<gate>.unknown' = unknown queries shown any suggestion"}
print("stress", len(cats), st)
write_json(os.path.join(EVID, "parts", "e05-gallery-size.json"), {"unknown_budget": round(BUDGET, 4), "draws_per_half": 300, "note": "rates are pooled over draws and halves; thresholds are those of the full gallery and are not re-tuned per size", **out})
print("written", round(time.time() - t0), "s")
