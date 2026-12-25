"""The single run of the frozen baseline, F1 and F2 on the fresh holdout.

  python eval/reid/v2/h11-holdout.py   → docs/evidence/reid-v2/holdout-metrics.json   (refuses to overwrite)

Everything it uses is read from eval/reid/v2/frozen-v2.json; nothing is tuned here. Requires h10-prepare.ts,
b1-quality.ts and d01-embed.ts to have been run with --partition holdout (which the lock allows only after the freeze).
"""
import datetime, hashlib, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, HOLDOUT_MANIFEST, ROOT, V2, assert_holdout_open, read_json, write_json
assert_holdout_open()
from core import Pool, rates, rounded, score_queries, select_refs, target_table
from decision import score as model_score, table
from fast import Arr, boot_masks, budget_threshold, fixed_masks, gate_masks, masks_counts, matched_recall, paired_masks, resample_groups
from finalist import apply, first_inliers
from head import apply_to_dict, head_from_json
from limits import judge

OUT = os.path.join(EVID, "holdout-metrics.json")
# --correct <file>: recompute after a fix to the METRIC code only. The superseded output stays on disk under <file>,
# and this run stops unless every as-frozen count of every system is identical to it (nothing about the systems,
# their thresholds or the queries may differ).
SUPERSEDED = sys.argv[sys.argv.index("--correct") + 1] if "--correct" in sys.argv else None
if os.path.exists(OUT):
    raise SystemExit("holdout-metrics.json already exists. The holdout is run once.")
t0 = time.time()
FZ = read_json(os.path.join(V2, "frozen-v2.json"))
sha = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()
head_path = os.path.join(ROOT, FZ["finalist"]["representation"]["head"]["file"])
assert sha(head_path) == FZ["finalist"]["representation"]["head"]["sha256"], "the head file is not the frozen one"
HEAD = head_from_json(read_json(head_path))
SHIPPED = {k: FZ["baseline"]["decision"][k] for k in ("floor", "strong", "margin")}
P1, P2 = FZ["finalist"]["decision"], FZ["secondary_system"]["decision"]
LIM = FZ["quality_limits"]
BUDGET = FZ["unknown_budget"]["value"]
B = FZ["holdout_protocol"]["bootstrap"]["resamples"]

P = Pool("holdout")
raw = P.vectors("dinov2-small.fp32", "crop")
hv = apply_to_dict(HEAD, raw)
missing = [q["key"] for q in P.queries if q["key"] not in raw]
assert not missing, f"holdout queries without a vector: {missing[:5]}"
assessable = lambda sc: judge(P.quality[sc.key], LIM)["assessable"]


def run(select):
    refs = [r for r in select_refs(P, select, 3, raw) if r["key"] in raw]
    expected = len(select_refs(P, select, 3, raw))
    assert len(refs) == expected, f"{expected - len(refs)} admitted references have no vector"
    sb = score_queries(P, refs, raw); sh = score_queries(P, refs, hv)
    AB, AH = Arr(sb), Arr(sh)
    idx = np.arange(AB.n)
    ok = np.asarray([assessable(s) for s in sh])
    res = {"gallery": {"identities": len({r["identity"] for r in refs}), "reference_photographs": len(refs), "admission": select}, "queries": {"known": int(AB.known.sum()), "unknown": int((~AB.known).sum()), "known_identities": len({s.identity for s in sb if s.known})},
           "random_top_k_baseline": {"top1": round(1 / len({r["identity"] for r in refs}), 4), "top3": round(3 / len({r["identity"] for r in refs}), 4)},
           "queries_refused_by_the_quality_rule": {"known": int((~ok & AB.known).sum()), "unknown": int((~ok & ~AB.known).sum()), "files": [s.key for s, o in zip(sh, ok) if not o], "effect": "F1 and F2 show nothing for a refused photograph (it counts as a miss when the cat is known); the baseline has no such rule"}}
    systems = {}
    bm = fixed_masks(AB, idx, **SHIPPED)
    systems["baseline"] = (AB, bm, np.where(AB.known, AB.s_true, AB.s[:, 0]), np.ones(AB.n, bool))
    F1, *_ = table(sh, lambda sc: P.quality.get(sc.key))
    m1, zs1, _ = apply(AH, F1, P1)
    m1 = tuple(m & ok if m.dtype == bool else np.where(ok, m, 0) for m in m1)
    systems["F1"] = (AH, m1, np.where((F1["s1"] >= P1["similarity_floor"]) & ok, zs1, -np.inf), (AH.tr <= 3) & (AH.s_true >= P1["similarity_floor"]))
    F2, *_ = table(sh, lambda sc: P.quality.get(sc.key), None, {"first_inliers": first_inliers(sh, {"holdout": refs})})
    m2, zs2, _ = apply(AH, F2, P2)
    m2 = tuple(m & ok if m.dtype == bool else np.where(ok, m, 0) for m in m2)
    systems["F2"] = (AH, m2, np.where((F2["s1"] >= P2["similarity_floor"]) & ok, zs2, -np.inf), (AH.tr <= 3) & (AH.s_true >= P2["similarity_floor"]))
    out = {}
    for name, (A, masks, gate, hit_ok) in systems.items():
        c = masks_counts(A, masks); r = rates(c)
        out[name] = {"counts": c, "rates": rounded(r), "project_targets": target_table(r), "ci95_identity_bootstrap": boot_masks(A, masks, B=B, seed=FZ["holdout_protocol"]["bootstrap"]["seeds"]["intervals"]),
                     "all_targets_met": all(v["met"] is True for v in target_table(r).values())}
    res["as_frozen"] = out
    base_unknown_rate = out["baseline"]["rates"]["unknown_false_suggestion_rate"]
    res["paired_vs_baseline_as_frozen"] = {name: paired_masks(AB, bm, systems[name][0], systems[name][1], B=B, seed=FZ["holdout_protocol"]["bootstrap"]["seeds"]["paired"]) for name in ("F1", "F2")}
    # matched unknown budget (thresholds re-set on the holdout unknown queries: a comparison, not a deployable setting)
    matched = {}
    budgets = {"baseline_observed_rate": base_unknown_rate, "development_budget": BUDGET, "ten_percent": 0.10}
    for bname, b in budgets.items():
        row = {"budget": round(b, 4)}
        for name, (A, _, gate, hit_ok) in systems.items():
            rate, hits, unk = matched_recall(A.known, A.tr, gate, hit_ok, idx, b)
            row[name] = {"true_known_suggestions": hits, "known": int(A.known.sum()), "rate": round(rate, 4), "unknown_false_suggestion_rate": round(unk, 4)}
        g = np.random.default_rng(FZ["holdout_protocol"]["bootstrap"]["seeds"]["paired"])
        d = {"F1": [], "F2": []}
        for _ in range(B):
            ri = resample_groups(AB, g)
            bb = b if bname != "baseline_observed_rate" else float(bm[0][ri][~AB.known[ri]].mean())
            base_r = matched_recall(AB.known, AB.tr, systems["baseline"][2], systems["baseline"][3], ri, bb)[0]
            for name in d:
                A, _, gate, hit_ok = systems[name]
                d[name].append(matched_recall(A.known, A.tr, gate, hit_ok, ri, bb)[0] - base_r)
        for name, v in d.items():
            v = np.asarray(v)
            row[f"{name}_minus_baseline"] = {"point": round(row[name]["rate"] - row["baseline"]["rate"], 4), "ci95": [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4)], "share_of_resamples_higher": round(float((v > 0).mean()), 4), "share_lower": round(float((v < 0).mean()), 4)}
        matched[bname] = row
    res["matched_unknown_budget"] = matched
    # raw ranking, paired
    g = np.random.default_rng(FZ["holdout_protocol"]["bootstrap"]["seeds"]["paired"]); d1, d3 = [], []
    for _ in range(B):
        ri = resample_groups(AB, g); k = AB.known[ri]; n = max(1, k.sum())
        d1.append((((AH.tr[ri] == 1) & k).sum() - ((AB.tr[ri] == 1) & k).sum()) / n); d3.append((((AH.tr[ri] <= 3) & k).sum() - ((AB.tr[ri] <= 3) & k).sum()) / n)
    q = lambda v: {"ci95": [round(float(np.quantile(v, .025)), 4), round(float(np.quantile(v, .975)), 4)], "share_of_resamples_higher": round(float((np.asarray(v) > 0).mean()), 4)}
    res["raw_ranking"] = {"baseline": {"top1": int(((AB.tr == 1) & AB.known).sum()), "top3": int(((AB.tr <= 3) & AB.known).sum())}, "head_F1_F2": {"top1": int(((AH.tr == 1) & AH.known).sum()), "top3": int(((AH.tr <= 3) & AH.known).sum())}, "known": int(AB.known.sum()),
                          "head_minus_baseline_top1": q(d1), "head_minus_baseline_top3": q(d3)}
    per_query = [{"file": s.key, "known": bool(s.known), "baseline": {"rank_of_right_cat": s.true_rank(), "best_score": round(s.feat["s1"], 4), "shown": bool(bm[0][i]), "right_cat_shown": bool(bm[1][i]), "highlighted": bool(bm[3][i])},
                  "F1": {"rank_of_right_cat": sh[i].true_rank(), "best_score": round(sh[i].feat["s1"], 4), "lead": round(sh[i].feat["margin"], 4), "shown": bool(m1[0][i]), "right_cat_shown": bool(m1[1][i]), "highlighted": bool(m1[3][i])},
                  "F2": {"inliers_input": round(float(F2["first_inliers"][i]), 3), "shown": bool(m2[0][i]), "right_cat_shown": bool(m2[1][i]), "highlighted": bool(m2[3][i])},
                  "detector_cats": P.prep[s.key]["cats"]} for i, s in enumerate(sb)]
    return res, per_query, (refs, sb, sh)


primary, per_query, (refs, sb, sh) = run("session")
secondary_first3, _, _ = run("first")


# galleries of six cats: 300 draws of 6 enrolled holdout cats; thresholds unchanged
def per_cat(v, refs_, items):
    ids = sorted({r["identity"] for r in refs_}); col = {c: j for j, c in enumerate(ids)}
    R = np.stack([v[r["key"]] for r in refs_]); rid = np.asarray([col[r["identity"]] for r in refs_])
    S = np.stack([v[q["key"]] for q in items]) @ R.T
    return ids, col, np.stack([S[:, rid == j].max(1) for j in range(len(ids))], axis=1)


def small(v, decide, N=6, draws=300, seed=20261228):
    ids, col, MK = per_cat(v, refs, P.known); _, _, MU = per_cat(v, refs, P.unknown)
    tc = np.asarray([col[q["identity"]] for q in P.known]); enrolled = np.unique(tc)
    g = np.random.default_rng(seed); tot = np.zeros(6)
    for _ in range(draws):
        cols = np.sort(g.permutation(enrolled)[:N]); inside = np.isin(tc, cols)
        K = MK[inside][:, cols]; t = np.searchsorted(cols, tc[inside]); U = MU[:, cols]
        ok_ = np.argsort(-K, axis=1); sk = np.take_along_axis(K, ok_, 1); su = -np.sort(-U, axis=1)
        rank = (ok_ == t[:, None]).argmax(1) + 1
        open_k, floor = decide(sk[:, 0], sk[:, 0] - sk[:, 1]); open_u, _ = decide(su[:, 0], su[:, 0] - su[:, 1])
        s_true = K[np.arange(len(K)), t]
        tot += [len(K), (rank == 1).sum(), (rank <= 3).sum(), (open_k & (rank <= 3) & (s_true >= floor)).sum(), len(U), open_u.sum()]
    return {"draws": draws, "cats": N, "raw_top1": round(tot[1] / tot[0], 4), "raw_top3": round(tot[2] / tot[0], 4), "random_top1": round(1 / N, 4), "random_top3": round(3 / N, 4), "true_known_suggestion_rate": round(tot[3] / tot[0], 4), "unknown_false_suggestion_rate": round(tot[5] / tot[4], 4)}


w = P1["show"]["weights"]; b_ = P1["show"]["bias"]
six = {"baseline": small(raw, lambda s1, m: (s1 >= SHIPPED["floor"], SHIPPED["floor"])),
       "F1": small(hv, lambda s1, m: ((s1 >= P1["similarity_floor"]) & (w[0] * s1 + w[1] * m + b_ >= P1["show_threshold"]), P1["similarity_floor"])),
       "note": "quality refusals are not applied here; F2 is not run at this size (its ORB input would have to be recomputed for every draw)"}

# stress: the holdout gallery plus every development identity as a distractor
dev_refs, dev_raw = [], {}
for h in ("dev", "final"):
    Pd = Pool(h); vd = Pd.vectors("dinov2-small.fp32", "crop")
    for r in select_refs(Pd, "session", 3, vd):
        dev_refs.append({**r, "identity": f"{h}:{r['identity']}"}); dev_raw[r["key"]] = vd[r["key"]]
dev_hv = apply_to_dict(HEAD, dev_raw)
all_refs = refs + dev_refs
sb2 = score_queries(P, all_refs, {**raw, **dev_raw}); sh2 = score_queries(P, all_refs, {**hv, **dev_hv})
AB2, AH2 = Arr(sb2), Arr(sh2)
F1s, *_ = table(sh2, lambda sc: P.quality.get(sc.key))
ms, _, _ = apply(AH2, F1s, P1)
stress = {"gallery_identities": len({r["identity"] for r in all_refs}), "reference_photographs": len(all_refs), "random_top1": round(1 / len({r["identity"] for r in all_refs}), 4),
          "baseline": {"counts": masks_counts(AB2, fixed_masks(AB2, np.arange(AB2.n), **SHIPPED))}, "F1": {"counts": masks_counts(AH2, ms)},
          "caveat": "the 171 distractor cats are development identities; the photographs of 87 of them (first half) were used to fit the head, so for F1 these distractors are not unseen. Quality refusals are not applied here."}
for k in ("baseline", "F1"): stress[k]["rates"] = rounded(rates(stress[k]["counts"]))

correction = None
if SUPERSEDED:
    old = read_json(os.path.join(EVID, SUPERSEDED))
    for sec, new in (("primary", primary), ("secondary_first_three_by_file_name", secondary_first3)):
        for name in ("baseline", "F1", "F2"):
            assert old[sec]["as_frozen"][name]["counts"] == new["as_frozen"][name]["counts"], f"as-frozen counts changed for {sec}/{name}: this is not a metric-only correction"
    correction = {"supersedes": SUPERSEDED, "superseded_run_at": old["run_at"], "superseded_file_sha256": sha(os.path.join(EVID, SUPERSEDED)),
                  "what_changed": "only lib/fast.py matched_recall (the 'matched_unknown_budget' rows): queries below F1/F2's similarity floor were wrongly counted as shown when fewer unknown queries were eligible than the budget allowed. Every as-frozen count of every system was checked to be identical to the superseded run before this file was written.",
                  "systems_thresholds_and_queries": "unchanged (frozen-v2.json sha256 is recorded in both files)"}

write_json(OUT, {
    "correction": correction,
    "run_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"), "frozen_at": FZ["frozen_at"], "frozen_file_sha256": sha(os.path.join(V2, "frozen-v2.json")), "holdout_manifest_sha256": sha(HOLDOUT_MANIFEST),
    "what": "one run of the frozen baseline, F1 (primary finalist) and F2 (experimental) on the fresh holdout; nothing was tuned on these photographs",
    "definitions": {"known_true_suggestion_rate": "known queries whose right cat is among the shown candidates / all known queries (target >= 0.80)", "unknown_false_suggestion_rate": "unknown queries shown any candidate / all unknown queries (target <= 0.10)",
                    "accepted_top1_precision": "highlighted first candidates that are right / ALL highlighted decisions, unknown cats included (target >= 0.90; null = nothing highlighted = undefined)", "accepted_known_coverage": "known queries with a highlighted candidate / all known queries (target >= 0.60)",
                    "ci95": "[low, high, share of resamples in which the rate was undefined]"},
    "primary": primary, "secondary_first_three_by_file_name": secondary_first3, "galleries_of_six": six, "stress_gallery": stress, "per_query_primary": per_query,
})
p = primary
for name in ("baseline", "F1", "F2"):
    c = p["as_frozen"][name]["counts"]
    print(f"{name:<9} raw top1 {c['raw_top1']}/{c['known']} top3 {c['raw_top3']} | true-known shown {c['shown_true']}/{c['known']} | unknown shown {c['unknown_any_suggestion']}/{c['unknown']} | highlighted correct {c['accepted_known_correct']} of {c['accepted_known'] + c['accepted_unknown']} (known highlighted {c['accepted_known']})")
print("matched budget:", {k: {n: v[n]["true_known_suggestions"] for n in ("baseline", "F1", "F2")} | {"F1-baseline": v["F1_minus_baseline"]} for k, v in p["matched_unknown_budget"].items()})
print("written", round(time.time() - t0), "s")
