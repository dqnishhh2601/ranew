"""Failure analysis and the B1 quality checks, on the pooled development queries. No query is excluded.

  python eval/reid/v2/e06-failures.py   → docs/evidence/reid-v2/parts/e06-failures.json

For every known query, where the right cat was lost:
  crop      the detector found no cat (the app answers 'no cat found' and compares nothing; the evaluation still
            compares the whole frame, and both outcomes are counted)
  ranking   the right cat is not among the first three
  gate      it is among the first three but nothing is shown
  shown     it is among the suggestions
for the frozen baseline (shipped thresholds) and for the candidate finalist (head + similarity floor + score/margin
gate, out-of-fold decisions). Then the same rates by photograph condition.
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, write_json
from decision import oof_decisions, table
from fast import Arr, fixed_masks
from limits import QUALITY_LIMITS, judge
from systems import HALVES, build, pool, vectors, HEAD

BUDGET = 14 / 186
t0 = time.time()
base, gal_b = build()
head, gal_h = build(head=HEAD)
AB, AH = Arr(base), Arr(head)
assert [s.key for s in base] == [s.key for s in head]
idx = np.arange(AB.n)
b_any, b_true, _, b_acc, _ = fixed_masks(AB, idx, 0.815, 0.85, 0.05)
F, y_show, y_acc, known = table(head, lambda sc: pool(sc.pool).quality.get(sc.key))
h_gate, h_hl, _, _ = oof_decisions(AH, F, y_show, y_acc, ["s1", "margin"], ["s1", "margin"], BUDGET, 0.95, 3.0)
h_true = h_gate & (AH.tr <= 3)

Q = [pool(s.pool).quality[s.key] for s in base]
verdict = [judge(q) for q in Q]
has_face = lambda h, key: pool(h).face.get(key, {}).get("faces", 0) > 0
face = [has_face(s.pool, s.key) for s in base]

# look-alikes and reference coverage of the right cat, on the baseline vectors
attr_lookalike = np.zeros(AB.n, bool); attr_fewrefs = np.zeros(AB.n, bool); attr_ref_face = np.zeros(AB.n, bool); best_true_ref = np.full(AB.n, np.nan)
for h in HALVES:
    v = vectors(h, "dinov2-small.fp32", "crop"); refs = gal_b[h]
    ids = np.asarray([r["identity"] for r in refs]); R = np.stack([v[r["key"]] for r in refs]); RR = R @ R.T
    nearest_other = {c: RR[np.ix_(ids == c, ids != c)].max() for c in set(ids)}
    cut = np.quantile(list(nearest_other.values()), 0.75)
    fidx = pool(h).face
    for i, s in enumerate(base):
        if s.pool != h or not s.known: continue
        mine = ids == s.identity
        attr_lookalike[i] = nearest_other[s.identity] >= cut
        attr_fewrefs[i] = mine.sum() < 3
        attr_ref_face[i] = any(has_face(h, r["key"]) for r, m_ in zip(refs, mine) if m_)
        best_true_ref[i] = float((R[mine] @ v[s.key]).max())

K = known
cats = np.asarray([q["cats"] for q in Q])
conds = {
    "all known queries": np.ones(AB.n, bool),
    "detector found no cat (whole frame compared; the app would answer 'no cat found')": cats == 0,
    "detector found more than one cat (most confident box compared; the app asks the person to crop)": cats > 1,
    "exactly one cat found": cats == 1,
    "soft or blurred (relative sharpness below the advice level)": np.asarray([q["relSharp"] < QUALITY_LIMITS["adviseRelSharp"] for q in Q]),
    "lowest quarter of relative sharpness": np.asarray([q["relSharp"] for q in Q]) <= np.quantile([q["relSharp"] for q, k in zip(Q, K) if k], 0.25),
    "small subject (crop shorter side below 240 px)": np.asarray([q["subjectShortSide"] < QUALITY_LIMITS["adviseSubjectShortSide"] for q in Q]),
    "subject fills under 20% of the frame": np.asarray([q["subjectShare"] < 0.2 for q in Q]),
    "low light (brightest 5% of the frame below 140)": np.asarray([q["frameP95"] < 140 for q in Q]),
    "dark crop (mean brightness below 80: dark coat or shade)": np.asarray([q["cropMean"] < 80 for q in Q]),
    "face visible to the cascade (roughly frontal)": np.asarray(face),
    "no face visible (side, back, far)": ~np.asarray(face),
    "face visible in the query but in none of the cat's references": np.asarray(face) & ~attr_ref_face,
    "a look-alike is enrolled (the cat's references are among the 25% closest to another cat's)": attr_lookalike,
    "no look-alike enrolled": ~attr_lookalike,
    "the cat has fewer than three references": attr_fewrefs,
    "no close reference view (best similarity to the cat's own references in the lowest quarter)": best_true_ref <= np.nanquantile(best_true_ref[K], 0.25),
}


def stage(A, shown_any, shown_true, m):
    k = m & K; n = int(k.sum())
    if not n: return {"known_queries": 0}
    return {"known_queries": n, "lost_at_ranking_not_in_first_three": int((k & (A.tr > 3)).sum()), "in_first_three_but_not_first": int((k & (A.tr > 1) & (A.tr <= 3)).sum()),
            "lost_at_gate_in_first_three_but_nothing_or_only_others_shown": int((k & (A.tr <= 3) & ~shown_true).sum()), "shown_right_cat": int((k & shown_true).sum()), "first_and_right": int((k & shown_true & (A.tr == 1)).sum()),
            "raw_top1": int((k & (A.tr == 1)).sum()), "raw_top3": int((k & (A.tr <= 3)).sum()), "wrong_cats_only_shown": int((k & shown_any & ~shown_true).sum())}

by_cond = {name: {"baseline": stage(AB, b_any, b_true, m), "finalist_candidate": stage(AH, h_gate, h_true, m), "unknown_queries": int((m & ~K).sum()),
                  "unknown_shown_baseline": int((m & ~K & b_any).sum()), "unknown_shown_finalist_candidate": int((m & ~K & h_gate).sum())} for name, m in conds.items()}
for name, d in by_cond.items():
    b, f = d["baseline"], d["finalist_candidate"]
    if b["known_queries"]: print(f"{name[:58]:<58} n={b['known_queries']:>3} | base top1 {b['raw_top1']:>3} top3 {b['raw_top3']:>3} shown {b['shown_right_cat']:>3} | finalist top1 {f['raw_top1']:>3} top3 {f['raw_top3']:>3} shown {f['shown_right_cat']:>3} | unk {d['unknown_queries']:>3}: {d['unknown_shown_baseline']}/{d['unknown_shown_finalist_candidate']}")

# quality rule: accepted and refused, every development photograph
allq = {"reference": [], "query": [], "unknown_query": []}
for h in HALVES:
    for it in pool(h).items: allq[it["role"]].append((it["key"], pool(h).quality[it["key"]]))
quality = {"limits": QUALITY_LIMITS, "by_role": {}}
for role, lst in allq.items():
    vs = [judge(q) for _, q in lst]
    issues = {}
    for (k, _), v in zip(lst, vs):
        for i in v["issues"]: issues.setdefault(i, []).append(k)
    advice = {}
    for v in vs:
        for a in v["advice"]: advice[a] = advice.get(a, 0) + 1
    naive_dark = sum(q["cropMean"] < 60 for _, q in lst)
    quality["by_role"][role] = {"photographs": len(lst), "accepted": sum(v["assessable"] for v in vs), "refused": sum(not v["assessable"] for v in vs), "refused_by_issue": {i: len(k) for i, k in issues.items()}, "refused_files": sorted({k for ks in issues.values() for k in ks}),
                                "advice_given": advice, "dark_crops_mean_below_60": naive_dark, "of_those_refused_as_too_dark": sum(q["cropMean"] < 60 and "too_dark" in v["issues"] for (_, q), v in zip(lst, vs)),
                                "note": "a rule on the crop's mean brightness would have refused every dark crop; the frame-based rule refuses only unlit scenes"}
ref_m = np.asarray([not v["assessable"] for v in verdict])
quality["refused_queries_outcome"] = {"known_refused": int((ref_m & K).sum()), "known_refused_raw_top1_baseline": int((ref_m & K & (AB.tr == 1)).sum()), "unknown_refused": int((ref_m & ~K).sum()), "unknown_refused_that_baseline_showed_a_suggestion": int((ref_m & ~K & b_any).sum())}
dark = np.asarray([q["cropMean"] < 80 for q in Q])
quality["dark_crops_are_not_worse"] = {"known_dark": int((dark & K).sum()), "raw_top1_dark_baseline": int((dark & K & (AB.tr == 1)).sum()), "raw_top1_dark_head": int((dark & K & (AH.tr == 1)).sum()), "known_not_dark": int((~dark & K).sum()), "raw_top1_not_dark_baseline": int((~dark & K & (AB.tr == 1)).sum()), "raw_top1_not_dark_head": int((~dark & K & (AH.tr == 1)).sum())}
print({r: {k: v for k, v in d.items() if k in ("photographs", "refused", "refused_by_issue", "advice_given", "dark_crops_mean_below_60", "of_those_refused_as_too_dark")} for r, d in quality["by_role"].items()})
print(quality["refused_queries_outcome"], quality["dark_crops_are_not_worse"])

totals = {"baseline_shipped": stage(AB, b_any, b_true, np.ones(AB.n, bool)), "finalist_candidate_out_of_fold": stage(AH, h_gate, h_true, np.ones(AH.n, bool)),
          "unknown": {"queries": int((~K).sum()), "shown_baseline": int((~K & b_any).sum()), "shown_finalist_candidate": int((~K & h_gate).sum())},
          "highlighted": {"baseline": {"known": int((K & b_acc).sum()), "known_correct": int((K & b_acc & (AB.tr == 1)).sum()), "unknown": int((~K & b_acc).sum())},
                          "finalist_candidate": {"known": int((K & h_hl).sum()), "known_correct": int((K & h_hl & (AH.tr == 1)).sum()), "unknown": int((~K & h_hl).sum())}}}
print(totals)
write_json(os.path.join(EVID, "parts", "e06-failures.json"), {
    "systems": {"baseline": "frozen baseline at shipped thresholds", "finalist_candidate": "head (cross-fitted) + similarity floor at 3 × budget + score/margin gate; decisions are out-of-fold (coefficients from three folds of identities, thresholds from a fourth)"},
    "totals": totals, "by_condition": by_cond, "quality_rule": quality,
    "conditions_note": "conditions are measured, not hand-labelled: 'angle' is approximated by whether the frontal cat-face cascade fires, 'same coat' by how close the cat's references are to another enrolled cat's, 'missing view' by the best similarity to the cat's own references; gallery size is in e05",
})
print("written", round(time.time() - t0), "s")
