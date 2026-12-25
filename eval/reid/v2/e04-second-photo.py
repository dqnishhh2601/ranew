"""B6 — an optional second photograph of the same cat, taken on another occasion, fused by averaging per-cat scores.

  python eval/reid/v2/e04-second-photo.py   → docs/evidence/reid-v2/parts/e04-second-photo.json

The unknown-only identities of the development pool have one photograph each, so a second view of an UNKNOWN cat does
not exist there. This experiment therefore uses a leave-one-identity-out protocol on the enrolled identities that have
at least two held-out queries from different capture sessions:
  known case    the pair (a, b) is scored against the full gallery
  unknown case  the same pair is scored against the gallery WITHOUT that identity (the cat is then truly unknown to it)
Every ordered pair of different-session queries of an identity is used; resampling is over identities.
Operating points are in-sample at the common unknown budget (this experiment has its own unknown population, so its
numbers are compared within this file only).
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, write_json
from core import select_refs
from fast import budget_threshold
from systems import HALVES, pool, vectors, HEAD

BUDGET = 14 / 186
t0 = time.time()


def collect(head):
    rows = []  # one per ordered pair
    for h in HALVES:
        P = pool(h); v = vectors(h, "dinov2-small.fp32", "crop", head)
        refs = select_refs(P, "session", 3, v)
        ids = sorted({r["identity"] for r in refs}); col = {c: j for j, c in enumerate(ids)}
        R = np.stack([v[r["key"]] for r in refs]); rid = np.asarray([col[r["identity"]] for r in refs])
        byq = {}
        for q in P.known: byq.setdefault(q["identity"], []).append(q)
        for ident, qs in sorted(byq.items()):
            if len(qs) < 2: continue
            S = np.stack([v[q["key"]] for q in qs]) @ R.T
            M = np.full((len(qs), len(ids)), -9.0)
            for j in range(len(ids)): M[:, j] = S[:, rid == j].max(1)
            t = col[ident]
            for a in range(len(qs)):
                for b in range(len(qs)):
                    if a == b or qs[a]["session"] == qs[b]["session"]: continue
                    for case in ("known", "unknown"):
                        one, two = M[a].copy(), (M[a] + M[b]) / 2
                        if case == "unknown": one[t] = -9; two[t] = -9
                        r = {"group": f"{h}:{ident}", "case": case}
                        for name, sc in (("single", one), ("fused", two)):
                            o = np.argsort(-sc)
                            r[name] = {"s1": float(sc[o[0]]), "margin": float(sc[o[0]] - sc[o[1]]), "rank": int(np.flatnonzero(o == t)[0]) + 1 if case == "known" else 99}
                        rows.append(r)
    return rows


def summarise(rows, idx=None):
    rows = rows if idx is None else [rows[i] for i in idx]
    K = [r for r in rows if r["case"] == "known"]; U = [r for r in rows if r["case"] == "unknown"]
    out = {"pairs_known": len(K), "pairs_unknown": len(U)}
    for name in ("single", "fused"):
        d = {"raw_top1": sum(r[name]["rank"] == 1 for r in K) / len(K), "raw_top3": sum(r[name]["rank"] <= 3 for r in K) / len(K)}
        for gate in ("s1", "margin"):
            thr = budget_threshold([r[name][gate] for r in U], BUDGET)
            d[f"true_known_suggestion_rate_at_budget_gate_{gate}"] = sum(r[name][gate] >= thr and r[name]["rank"] <= 3 for r in K) / len(K)
            d[f"first_candidate_correct_at_budget_gate_{gate}"] = sum(r[name][gate] >= thr and r[name]["rank"] == 1 for r in K) / len(K)
        out[name] = d
    # second photograph only when the first is not confident: the first photograph alone may open the gate at half the
    # budget; otherwise the fused score decides, with its threshold set so that the TOTAL unknown rate stays in budget
    thr1 = budget_threshold([r["single"]["margin"] for r in U], BUDGET / 2)
    rest_u = [r for r in U if r["single"]["margin"] < thr1]
    allowed = int(np.floor(BUDGET * len(U) + 1e-9)) - (len(U) - len(rest_u))
    fu = np.sort([r["fused"]["margin"] for r in rest_u])[::-1]
    thr2 = float(fu[allowed] + 1e-9) if 0 <= allowed < len(fu) else float("inf")
    hit = sum((r["single"]["margin"] >= thr1 and r["single"]["rank"] <= 3) or (r["single"]["margin"] < thr1 and r["fused"]["margin"] >= thr2 and r["fused"]["rank"] <= 3) for r in K)
    out["second_photograph_only_when_first_is_not_confident"] = {"true_known_suggestion_rate_at_budget": hit / len(K), "share_of_known_queries_asked_for_a_second_photograph": sum(r["single"]["margin"] < thr1 for r in K) / len(K),
                                                               "share_of_unknown_queries_asked": len(rest_u) / len(U)}
    return out


def flat(d, pre=""):
    o = {}
    for k, v in d.items():
        if isinstance(v, dict): o.update(flat(v, pre + k + "."))
        else: o[pre + k] = v
    return o


result = {}
for name, head in (("base", None), ("head", HEAD)):
    rows = collect(head)
    point = summarise(rows)
    groups = sorted({r["group"] for r in rows}); members = {g_: [i for i, r in enumerate(rows) if r["group"] == g_] for g_ in groups}
    g = np.random.default_rng(20261227)
    draws = []
    for _ in range(1000):
        idx = [i for j in g.integers(0, len(groups), len(groups)) for i in members[groups[j]]]
        draws.append(flat(summarise(rows, idx)))
    def ci(k): v = np.asarray([d[k] for d in draws]); return [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4)]
    def diff(k):
        v = np.asarray([d["fused." + k] - d["single." + k] for d in draws]); return {"ci95": [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4)], "share_better": round(float((v > 0).mean()), 4)}
    fp = flat(point)
    result[name] = {"identities": len(groups), "point": {k: (round(v, 4) if isinstance(v, float) else v) for k, v in fp.items()}, "ci95": {k: ci(k) for k in fp if isinstance(fp[k], float)},
                    "fused_minus_single": {k: diff(k) for k in point["single"]}}
    p = point; print(name, "identities", len(groups), "pairs", p["pairs_known"], "| top1 single %.3f fused %.3f | top3 %.3f → %.3f | recall@budget(margin gate) %.3f → %.3f | (s1 gate) %.3f → %.3f | ask-when-unsure %.3f asking %.2f" % (
        p["single"]["raw_top1"], p["fused"]["raw_top1"], p["single"]["raw_top3"], p["fused"]["raw_top3"], p["single"]["true_known_suggestion_rate_at_budget_gate_margin"], p["fused"]["true_known_suggestion_rate_at_budget_gate_margin"],
        p["single"]["true_known_suggestion_rate_at_budget_gate_s1"], p["fused"]["true_known_suggestion_rate_at_budget_gate_s1"], p["second_photograph_only_when_first_is_not_confident"]["true_known_suggestion_rate_at_budget"], p["second_photograph_only_when_first_is_not_confident"]["share_of_known_queries_asked_for_a_second_photograph"]), flush=True)

prep_ms = []
for h in HALVES:
    P = pool(h)
    prep_ms += [P.prep[q["key"]]["msSanitise"] + P.prep[q["key"]]["msDetect"] for q in P.queries]
write_json(os.path.join(EVID, "parts", "e04-second-photo.json"), {
    "protocol": "leave-one-identity-out on enrolled identities with two or more different-session queries; ordered pairs; in-sample thresholds at the unknown budget; identity bootstrap (1000)",
    "unknown_budget": round(BUDGET, 4), "fusion": "mean of the two photographs' per-cat scores (nearest reference each)",
    "independence": "the two photographs of a pair always come from different capture sessions; two frames of one burst were never paired, so this is the favourable case a prompt should ask for ('another angle, a moment later' is weaker than this)",
    "extra_cost_per_second_photograph": {"sanitise_plus_detect_ms_median_from_preparation_log": round(float(np.median(prep_ms)), 1), "plus": "one more encoder pass (see latency.json)", "note": "a second upload, detection and embedding: roughly doubles the server time of one Identify request"},
    "systems": result,
})
print("written", round(time.time() - t0), "s")
