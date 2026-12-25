"""B5 — learned open-set decision vs fixed thresholds, on the pooled development queries.

  python eval/reid/v2/e03-decision.py [--system base|head]   → docs/evidence/reid-v2/parts/e03-decision.<system>.json

Protocol (lib/protocol2.py): 60 random splits of IDENTITIES into fit 50% / calibrate 25% / test 25%.
  fit        → logistic coefficients
  calibrate  → gate threshold (unknown false-suggestion rate ≤ budget) and accept threshold (precision over all
               accepted decisions, unknown cats included, ≥ 0.95 with the most accepted known queries)
  test       → counts, summed over the splits
The control row uses the best score alone, its thresholds chosen on the same calibration identities.
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, write_json
from core import auroc, rates, rounded
from decision import FEATURE_SETS, fit, mc_gate, score, table
from fast import Arr, add_counts, budget_threshold, counts_from_masks, gate_masks, split_groups, counts_fixed
from protocol2 import ACCEPT_MIN_PRECISION, MC_SEED
from systems import build, pool, HEAD

SYSTEM = sys.argv[sys.argv.index("--system") + 1] if "--system" in sys.argv else "head"
REPEATS = 60
SHIPPED = {"floor": 0.815, "strong": 0.85, "margin": 0.05}
t0 = time.time()
base, _ = build()
BUDGET = (lambda c: c["unknown_any_suggestion"] / c["unknown"])(counts_fixed(Arr(base), np.arange(len(base)), **SHIPPED))
scored = base if SYSTEM == "base" else build(head=HEAD)[0]
raw_by_key = {s.key: s for s in base}
A = Arr(scored)
F, y_show, y_acc, known = table(scored, lambda sc: pool(sc.pool).quality.get(sc.key), raw_by_key)


def run(names_show, names_acc, C=1.0, floor_mult=None):
    return mc_gate(A, F, y_show, y_acc, names_show, names_acc, BUDGET, ACCEPT_MIN_PRECISION, C, REPEATS, MC_SEED, floor_mult)


def oof(names, y, C=1.0, folds=5, seed=MC_SEED):
    """Out-of-fold decision scores (identity-grouped 5-fold) for reliability tables and curves."""
    g = np.random.default_rng(seed)
    parts = split_groups(A, g, [1 / folds] * folds)
    z = np.zeros(A.n)
    for i, test in enumerate(parts):
        train = np.concatenate([p for j, p in enumerate(parts) if j != i])
        z[test] = score(fit(F, names, y, train, C), F, test)
    return z


def reliability(z, y, bins=6):
    """Equal-count bins of the out-of-fold score: mean logistic output vs observed share. On this development mix only
    (148 known / 186 unknown queries); the mix in real use is unknown, so this is a check of ordering and of
    over-confidence, not a calibrated probability."""
    p = 1 / (1 + np.exp(-z))
    order = np.argsort(p)
    out = []
    for chunk in np.array_split(order, bins):
        out.append({"n": int(len(chunk)), "mean_model_output": round(float(p[chunk].mean()), 3), "observed_share": round(float(y[chunk].mean()), 3), "score_range": [round(float(z[chunk].min()), 2), round(float(z[chunk].max()), 2)]})
    return out


def curve(gate, pts=(0.0, 0.02, 0.05, 0.075, 0.10, 0.15, 0.20, 0.30, 0.50, 1.0)):
    """True-known-suggestion rate (gate rule: right cat among the first three AND gate open) against the unknown false-suggestion rate."""
    out = []
    for b in pts:
        thr = budget_threshold(gate[~known], b)
        out.append({"unknown_false_suggestion_rate": round(float((gate[~known] >= thr).mean()), 4), "true_known_suggestion_rate": round(float(((gate >= thr) & known & (A.tr <= 3)).sum() / known.sum()), 4),
                    "first_candidate_correct_rate": round(float(((gate >= thr) & known & (A.tr == 1)).sum() / known.sum()), 4)})
    return out


rows = []
for label, names in FEATURE_SETS.items():
    for C in ((1.0,) if len(names) == 1 else (0.1, 1.0)):
        c = run(names, names, C)
        r = rates(c)
        zs = oof(names, y_show, C); za = oof(names, y_acc, C)
        rows.append({"features": names, "label": label, "C": C, "parameters_per_model": len(names) + 1, "test_counts_summed": c, "test_rates": rounded(r),
                     "oof_auroc_show": round(auroc(zs[y_show == 1], zs[y_show == 0]), 4), "oof_auroc_accept": round(auroc(za[y_acc == 1], za[y_acc == 0]), 4)})
        print(f"{label:<34} C={C:<4} true-known {r['known_true_suggestion_rate']:.3f} unknown-false {r['unknown_false_suggestion_rate']:.3f} accepted-precision {r['accepted_top1_precision'] if r['accepted_top1_precision'] is None else round(r['accepted_top1_precision'],3)} accepted-coverage {r['accepted_known_coverage']:.3f} first-correct-shown {c['shown_top1_true']/c['known']:.3f} | AUROC show {rows[-1]['oof_auroc_show']:.3f} accept {rows[-1]['oof_auroc_accept']:.3f} | {time.time()-t0:.0f}s", flush=True)

# mixed: gate by one feature set, accept by another
mixed = []
for gs, ac in (("score only (fixed threshold)", "score + margin"), ("score + margin", "score + margin + agreement"), ("score + margin + agreement", "score + margin")):
    c = run(FEATURE_SETS[gs], FEATURE_SETS[ac]); r = rates(c)
    mixed.append({"gate_features": FEATURE_SETS[gs], "accept_features": FEATURE_SETS[ac], "test_counts_summed": c, "test_rates": rounded(r)})
    print(f"gate[{gs}] accept[{ac}] true-known {r['known_true_suggestion_rate']:.3f} unknown-false {r['unknown_false_suggestion_rate']:.3f} acc-prec {r['accepted_top1_precision']} acc-cov {r['accepted_known_coverage']:.3f}", flush=True)

# the same models behind a similarity floor (needed for small galleries: e05)
floored = []
for label in ("score + margin", "score + margin + agreement"):
    for fm in (1.5, 2.0, 3.0):
        c = run(FEATURE_SETS[label], FEATURE_SETS[label], 1.0, fm); r = rates(c)
        floored.append({"features": FEATURE_SETS[label], "label": label, "similarity_floor_at_budget_times": fm, "test_counts_summed": c, "test_rates": rounded(r)})
        print(f"{label} behind a floor at {fm}×budget: true-known {r['known_true_suggestion_rate']:.3f} unknown-false {r['unknown_false_suggestion_rate']:.3f} acc-prec {r['accepted_top1_precision']} acc-cov {r['accepted_known_coverage']:.3f}", flush=True)

detail = {}
for label in ("score only (fixed threshold)", "score + margin", "score + margin + agreement"):
    names = FEATURE_SETS[label]
    zs, za = oof(names, y_show), oof(names, y_acc)
    detail[label] = {"reliability_show": reliability(zs, y_show), "reliability_accept": reliability(za, y_acc), "false_suggestion_vs_recall": curve(zs)}
detail["best score alone (no model)"] = {"false_suggestion_vs_recall": curve(F["s1"])}

write_json(os.path.join(EVID, "parts", f"e03-decision.{SYSTEM}.json"), {
    "system": "frozen baseline representation" if SYSTEM == "base" else "baseline + head (cross-fitted)", "unknown_budget": round(BUDGET, 4), "repeats": REPEATS,
    "protocol": "fit 50% / calibrate 25% / test 25% of identities; counts summed over the test parts", "rule": "gate rule: when the gate opens the first three cats are shown as possible; the first is highlighted when the accept score also passes",
    "base_rates_on_development": {"right_cat_in_first_three_or_unknown": round(float(y_show.mean()), 4), "first_candidate_correct": round(float(y_acc.mean()), 4)},
    "rows": rows, "mixed": mixed, "with_similarity_floor": floored, "reliability_and_curves": detail,
})
print("written", round(time.time() - t0), "s")
