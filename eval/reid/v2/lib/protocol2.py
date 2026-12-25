"""The pre-declared development protocol of the second round (written before any v2 comparison was read).

Unknown budget
  Every operating point in the development comparison is chosen at the SAME unknown-error budget: the share of
  development unknown queries that the shipped configuration shows a suggestion to (14 of 186 = 7.5%, measured
  in audit.json and recomputed in e01). A variant can therefore not look better by letting more unknown cats through.

Monte-Carlo cross-validation (fixed-threshold family)
  40 random splits of IDENTITIES into two halves (known and unknown identities split separately, seed 20261225).
  Thresholds are chosen on one half and applied to the other; counts are summed over the 40 test halves.
  floor  = smallest value on a 0.005 grid at which the unknown false-suggestion rate on the choosing half is ≤ budget
  accept = the (strong, margin) pair with the largest accepted-known coverage whose precision over ALL accepted
           decisions (unknown cats count as errors) is ≥ 0.95 on the choosing half; none → nothing is accepted.

Learned decision (B5)
  40 random splits of identities into fit 50% / calibrate 25% / test 25%. Coefficients come from the fit part only,
  thresholds from the calibration part only, counts from the test part only.

Primary development metric: true known suggestions after rejection / all known queries, at the budget.
Selection rule: a change is adopted only if (a) it improves the primary metric in the Monte-Carlo estimate AND the
paired bootstrap over identities puts at least 90% of resamples on the improved side for the primary metric or for raw
top-1, (b) it does not need a model, library or licence the app cannot ship, and (c) among adoptable variants within
one percentage point the simpler one (fewer stored numbers, no extra model) wins.
"""
import numpy as np
from core import rates
from fast import Arr, add_counts, choose_fixed, counts_fixed, split_groups

BUDGET_RULE = "the shipped configuration's unknown false-suggestion rate on the pooled development unknown queries"
MC_REPEATS = 40
MC_SEED = 20261225
ACCEPT_MIN_PRECISION = 0.95
SELECT_MIN_BOOTSTRAP_SHARE = 0.90


def mc_fixed(A, budget, repeats=MC_REPEATS, seed=MC_SEED):
    g = np.random.default_rng(seed)
    total = {}
    thr = []
    for _ in range(repeats):
        a, b = split_groups(A, g, [0.5, 0.5])
        f, s, m = choose_fixed(A, a, budget, ACCEPT_MIN_PRECISION)
        total = add_counts(total, counts_fixed(A, b, f, s, m))
        thr.append((f, s, m))
    thr = np.asarray(thr)
    return {"counts_summed_over_test_halves": total, "rates": {k: (None if v is None else round(v, 4)) for k, v in rates(total).items()},
            "thresholds_median": {"floor": float(np.median(thr[:, 0])), "strong": float(np.median(thr[:, 1])), "margin": float(np.median(thr[:, 2]))},
            "floor_iqr": [float(np.quantile(thr[:, 0], .25)), float(np.quantile(thr[:, 0], .75))], "splits_with_no_accept_rule": int((thr[:, 1] > 8).sum())}
