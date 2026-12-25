"""The exact candidate finalists on the pooled development queries, before anything is frozen.

  python eval/reid/v2/e08-finalist.py   → docs/evidence/reid-v2/parts/e08-finalist.json

For F1 and F2 (lib/finalist.py), on the cross-fitted head scores:
  • the three-way Monte-Carlo estimate (fit 50 / calibrate 25 / test 25 of identities, 60 splits) for three
    calibration rules of the highlight;
  • out-of-fold decisions for every development query, with identity-bootstrap intervals and a paired comparison
    against the frozen baseline at its shipped thresholds.
Pre-declared choice of the highlight rule: three calibration rules are tried in order of strictness (0.95; 0.95
"stable"; 1.0 "stable": lib/decision.py accept_threshold). The FIRST whose summed test precision (all highlighted
decisions, unknown cats counted as errors) is at least 0.90 is used; if none reaches it, the strictest.
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, write_json
from core import rates, rounded, target_table
from decision import mc_gate
from fast import Arr, boot_masks, fixed_masks, masks_counts, paired_masks
from finalist import SPECS, features, freeze
from systems import HEAD, build, pool

SHIPPED = {"floor": 0.815, "strong": 0.85, "margin": 0.05}
LEVELS = ((0.95, False), (0.95, True), (1.0, True))   # (calibration level, stable rule)
t0 = time.time()
base, _ = build()
AB = Arr(base); idx = np.arange(AB.n)
bm = fixed_masks(AB, idx, **SHIPPED)
cb = masks_counts(AB, bm)
BUDGET = cb["unknown_any_suggestion"] / cb["unknown"]
head, galleries = build(head=HEAD)
AH = Arr(head)
assert [s.key for s in base] == [s.key for s in head]
out = {"unknown_budget": round(BUDGET, 4), "head": HEAD, "baseline_at_shipped_thresholds": {"counts": cb, "rates": rounded(rates(cb)), "targets": target_table(rates(cb)), "ci95": boot_masks(AB, bm, B=1000)}, "candidates": {}}
print("baseline", {k: cb[k] for k in ("shown_true", "unknown_any_suggestion", "accepted_known", "accepted_known_correct", "accepted_unknown")})
for name, spec in SPECS.items():
    F, y_show, y_acc, known = features(head, galleries, lambda sc: pool(sc.pool).quality.get(sc.key), spec)
    mc = {}
    for lvl in LEVELS:
        c = mc_gate(AH, F, y_show, y_acc, spec["features"], spec["features"], BUDGET, lvl[0], floor_mult=spec["floor_budget_multiple"], stable=lvl[1]); r = rates(c)
        mc[str(lvl)] = {"test_counts_summed": c, "test_rates": rounded(r)}
        print(f"{name} MC level {lvl}: true-known {r['known_true_suggestion_rate']:.3f} unknown-false {r['unknown_false_suggestion_rate']:.3f} highlight precision {r['accepted_top1_precision']} coverage {r['accepted_known_coverage']:.3f} ({time.time()-t0:.0f}s)", flush=True)
    ok = [l for l in LEVELS if (mc[str(l)]["test_rates"]["accepted_top1_precision"] or 0) >= 0.90]
    level = ok[0] if ok else LEVELS[-1]
    params, oof = freeze(AH, F, y_show, y_acc, spec, BUDGET, level[0], level[1])
    c = masks_counts(AH, oof); r = rates(c)
    out["candidates"][name] = {"spec": spec, "monte_carlo": mc, "highlight_calibration_rule_chosen": {"min_precision": level[0], "stable": level[1]}, "level_reached_0_90_in_monte_carlo": bool(ok),
                               "out_of_fold": {"counts": c, "rates": rounded(r), "targets": target_table(r), "ci95": boot_masks(AH, oof, B=1000), "paired_vs_baseline": paired_masks(AB, bm, AH, oof, B=2000)},
                               "parameters_if_frozen_now": params}
    p = out["candidates"][name]["out_of_fold"]["paired_vs_baseline"]
    print(f"{name} out-of-fold: true-known {c['shown_true']}/{c['known']} unknown-false {c['unknown_any_suggestion']}/{c['unknown']} highlighted {c['accepted_known_correct']}/{c['accepted_known']}+{c['accepted_unknown']} | paired true-known diff {p['known_true_suggestion_rate']} | unknown diff {p['unknown_false_suggestion_rate']['ci95']}", flush=True)
write_json(os.path.join(EVID, "parts", "e08-finalist.json"), out)
print("written", round(time.time() - t0), "s")
