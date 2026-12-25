"""B0–B3 on the pooled development queries: representation, crop, reference choice, aggregation, encoder.

  python eval/reid/v2/e01-systems.py            → docs/evidence/reid-v2/parts/e01-systems.json

Every row is scored on the same development queries (148 known, 186 unknown; a row that could only be computed on
one half says so and is compared with the baseline on that half). For every row:
  raw top-1 / top-3 counts, the row at the SHIPPED thresholds, the row at the common unknown budget (thresholds chosen
  on one half of the identities and counted on the other, 40 random splits), and a paired bootstrap over identities
  against the frozen baseline row.
"""
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, write_json
from core import auroc, rates, rounded, score_queries, select_refs
from fast import Arr, counts_fixed, paired, recall_at_budget, interval
from protocol2 import mc_fixed, BUDGET_RULE
from systems import HALVES, build, pool, vectors, HEAD

SHIPPED = {"floor": 0.815, "strong": 0.85, "margin": 0.05}

t0 = time.time()
base_scored, _ = build()
BASE = Arr(base_scored)
base_by_key = {s.key: s for s in base_scored}
c0 = counts_fixed(BASE, np.arange(BASE.n), **SHIPPED)
BUDGET = c0["unknown_any_suggestion"] / c0["unknown"]
print(f"shipped on pooled development: {c0}  → unknown budget {BUDGET:.4f}")


def view_aware(head=None):
    """B2 'view-aware scoring': where both the query and a reference show a detected face, the pair's score is the
    mean of the cat-crop cosine and the face-crop cosine; every other pair uses the cat-crop cosine alone."""
    scored = []
    for h in HALVES:
        P = pool(h)
        vc = vectors(h, "dinov2-small.fp32", "crop", head); vf = vectors(h, "dinov2-small.fp32", "face", head)
        refs = select_refs(P, "session", 3, vc)
        Q = np.stack([vc[q["key"]] for q in P.queries]); R = np.stack([vc[r["key"]] for r in refs])
        S = Q @ R.T
        qi = [i for i, q in enumerate(P.queries) if q["key"] in vf]; ri = [j for j, r in enumerate(refs) if r["key"] in vf]
        if qi and ri:
            F = np.stack([vf[P.queries[i]["key"]] for i in qi]) @ np.stack([vf[refs[j]["key"]] for j in ri]).T
            S[np.ix_(qi, ri)] = 0.5 * (S[np.ix_(qi, ri)] + F)
        scored += score_queries(P, refs, vc, sim_override=S)
    return scored


HEAD_ROW = []


def row(rid, label, scored, note=None, full=False):
    A = Arr(scored)
    idx = np.arange(A.n)
    keys = [s.key for s in scored]
    same = len(keys) == BASE.n
    ref = BASE if same else Arr([base_by_key[k] for k in keys])
    c = counts_fixed(A, idx, **SHIPPED)
    rec_fixed, thr, hits = recall_at_budget(A, idx, BUDGET, "fixed")
    rec_gate, _, hits_gate = recall_at_budget(A, idx, BUDGET, "gate")
    kn = [s for s in scored if s.known]; un = [s for s in scored if not s.known]
    out = {
        "id": rid, "label": label, "note": note,
        "queries": {"known": int(A.known.sum()), "unknown": int((~A.known).sum()), "same_queries_as_baseline_row": same},
        "raw": {"top1": int(((A.tr == 1) & A.known).sum()), "top3": int(((A.tr <= 3) & A.known).sum()), "known": int(A.known.sum())},
        "at_shipped_thresholds": {"counts": {k: c[k] for k in ("shown_true", "unknown_any_suggestion", "accepted_known", "accepted_known_correct", "accepted_unknown")}, "note": "only comparable between rows whose scores are DINOv2 cosines without a head"},
        "at_unknown_budget_in_sample": {"threshold": round(thr, 4), "true_known_suggestions": hits, "rate": round(rec_fixed, 4), "ci95_identity_bootstrap": interval(A, lambda i: recall_at_budget(A, i, BUDGET, "fixed")[0], B=1000),
                                        "gate_rule_true_known_suggestions": hits_gate, "gate_rule_rate": round(rec_gate, 4)},
        "auroc_best_score_known_in_top3_vs_unknown": round(auroc([s.feat["s1"] for s in kn if (s.true_rank() or 9) <= 3], [s.feat["s1"] for s in un]), 4),
        "auroc_margin_top1_correct_vs_rest": round(auroc([s.feat["margin"] for s in kn if s.true_rank() == 1], [s.feat["margin"] for s in un] + [s.feat["margin"] for s in kn if s.true_rank() != 1]), 4),
        "paired_vs_baseline_row": paired(ref, A, BUDGET, B=1000),
    }
    if HEAD_ROW and same and rid != "H-head":
        out["paired_vs_head_row"] = paired(HEAD_ROW[0], A, BUDGET, B=1000)
    if rid == "H-head":
        HEAD_ROW.append(A)
    if not same:
        out["baseline_on_same_queries"] = {"top1": int(((ref.tr == 1) & ref.known).sum()), "top3": int(((ref.tr <= 3) & ref.known).sum()), "true_known_suggestions_at_budget": recall_at_budget(ref, idx, BUDGET, "fixed")[2]}
    if full:
        out["cross_validated_at_budget"] = mc_fixed(A, BUDGET)
    r = out["raw"]; p = out["paired_vs_baseline_row"]
    print(f"{rid:<26} top1 {r['top1']:>3} top3 {r['top3']:>3}/{r['known']} | shipped thr: true {c['shown_true']:>3} unk {c['unknown_any_suggestion']:>3} | @budget fixed {hits:>3} gate {hits_gate:>3} | P(top1 better) {p['raw_top1']['share_better']:.2f} P(recall better) {p['recall_at_budget']['share_better']:.2f} | {time.time() - t0:5.0f}s", flush=True)
    return out


rows = []
def add(rid, label, note=None, full=False, **kw):
    try:
        scored = kw.pop("scored") if "scored" in kw else build(**kw)[0]
    except FileNotFoundError as e:
        rows.append({"id": rid, "label": label, "not_run": str(e).replace("\\", "/")}); print(f"{rid:<26} NOT RUN: {e}"); return
    rows.append(row(rid, label, scored, note, full))

# ── B0
add("B0", "Frozen baseline: DINOv2-small CLS on the cat crop, three references in capture-session order, nearest reference", full=True)
add("B0-first3", "Same, but the three references that come first by file name (nearest stand-in for the app's 'oldest three approved')", select="first", full=True)
add("B0-colour-histogram", "Colour-histogram baseline (no learned model)", enc="hist")
# ── B1 crops
add("B1-full-frame", "Whole frame, no crop", view="full")
add("B1-letterbox", "Cat crop letterboxed to the square input (nothing cut off) instead of the processor's centre crop", view="pad")
add("B1-crop+letterbox", "Centre-cropped and letterboxed views together (two encoder passes per photograph)", view="crop+pad")
add("B1-face-or-crop", "Face/head crop from an OpenCV cat-face cascade where one is found, otherwise the cat crop", view="face|crop")
add("B1-crop+face", "Cat crop together with the face crop (the cat crop stands in when no face is found)", view="crop+face|crop")
# ── B2 references and aggregation (equal cap of three unless the label says otherwise)
add("B2-random3", "Three references at random (seeded)", select="random")
add("B2-diverse3", "Three references by farthest-point choice on the stored vectors (needs no label)", select="diverse", full=True)
add("B2-first3-top2mean", "First three by file name, mean of best two", select="first", agg="top2")
add("B2-session3-top2mean", "Session-order three, mean of best two", agg="top2")
add("B2-diverse3-top2mean", "Diverse three, mean of best two", select="diverse", agg="top2")
try:
    rows.append(row("B2-view-aware", "Session-order three; face-to-face cosine averaged in where both photographs show a detected face", view_aware()))
except FileNotFoundError as e:
    rows.append({"id": "B2-view-aware", "not_run": str(e).replace("\\", "/")}); print("B2-view-aware NOT RUN", e)
add("B2-cap5-session", "UNEQUAL CAP (five references, session order): for scale only", cap=5)
add("B2-all-pooled", "UNEQUAL CAP (every pooled reference, up to eight): for scale only", select="all")
# ── supervised linear head on the frozen encoder (cross-fitted between the two development halves)
add("H-head", "B0 + nuisance-attenuation head fitted on the OTHER development half", head=HEAD, full=True)
add("H-head-first3", "Head, first three by file name", head=HEAD, select="first", full=True)
add("H-head-diverse3", "Head, diverse three (chosen on the head's vectors)", head=HEAD, select="diverse", full=True)
add("H-head-top2mean", "Head, session three, mean of best two", head=HEAD, agg="top2")
add("H-head-letterbox", "Head on the letterboxed view", head=HEAD, view="pad")
add("H-head-crop+letterbox", "Head on both views (two encoder passes)", head=HEAD, view="crop+pad", full=True)
add("H-head-crop+face", "Head on cat crop + face crop", head=HEAD, view="crop+face|crop")
for lam in (0.3, 3.0):
    add(f"H-head-lam{lam}", f"Head with shrinkage {lam} instead of 1.0", head={"lam": lam, "m": HEAD["m"]})
for m in (32, 128, 192, None):
    add(f"H-head-m{m or 'full'}", f"Head that attenuates {'all 384' if m is None else 'only the ' + str(m) + ' strongest'} within-identity directions (the default is 64)", head={"lam": 1.0, "m": m})
add("H-head-patchmean", "Head on the mean of patch tokens instead of the CLS token", head=HEAD, feature="mean")
# ── B3 encoders
add("B3-dinov2-small-q8", "DINOv2-small, published 8-bit quantised ONNX (first development half only: round-one cache)", enc="dinov2-small.q8", halves=["dev"])
add("B3-clip-b32", "CLIP ViT-B/32 (round one; first half only; not re-run)", enc="clip-vit-b32.fp32", halves=["dev"])
add("B3-mobilenetv4", "MobileNetV4-conv-small (round one; first half only; not re-run)", enc="mobilenetv4-conv-small.fp32", halves=["dev"])
for enc, name in (("dinov2-base.fp32", "DINOv2-base (ViT-B/14, 768-d)"), ("siglip-base.fp32", "SigLIP-base patch16-224 vision tower (768-d pooled)"), ("dinov2-reg-small.fp32", "DINOv2-small with registers")):
    for halves in (HALVES, ["dev"]):
        try:
            if not all(all(q["key"] in pool(h).vectors(enc, "crop") for q in pool(h).queries) for h in halves):
                continue   # that half is not completely embedded: no partial rows
        except FileNotFoundError:
            continue
        tag = "" if halves == HALVES else "-firsthalf"
        note = None if halves == HALVES else "first development half only (the second half was not embedded in time)"
        add(f"B3-{enc.split('.')[0]}{tag}", f"{name}, session three", enc=enc, halves=halves, note=note, full=halves == HALVES)
        add(f"B3-{enc.split('.')[0]}-first3{tag}", f"{name}, first three by file name", enc=enc, select="first", halves=halves, note=note)
        if halves == HALVES:
            add(f"B3-{enc.split('.')[0]}-head", f"{name} + head (cross-fitted)", enc=enc, head=HEAD, full=True)
        break
    else:
        rows.append({"id": f"B3-{enc.split('.')[0]}", "label": name, "not_run": "no cached vectors: see report (compute limit on the shared machine)"})

write_json(os.path.join(EVID, "parts", "e01-systems.json"), {
    "what": "B0–B3 on the pooled development queries (old 'dev' and 'final' partitions, each scored against its own gallery)",
    "unknown_budget": {"rule": BUDGET_RULE, "value": round(BUDGET, 4), "counts": [c0["unknown_any_suggestion"], c0["unknown"]]},
    "shipped_thresholds": SHIPPED, "shipped_counts_on_development": c0, "shipped_rates_on_development": rounded(rates(c0)),
    "head": {"default": HEAD, "definition": "eval/reid/v2/lib/head.py", "cross_fitting": "the head applied to one development half is fitted on the photographs of the other half only"},
    "random_top_k_baseline": {h: {"gallery_identities": len(pool(h).gallery_ids), "top1": round(1 / len(pool(h).gallery_ids), 4), "top3": round(3 / len(pool(h).gallery_ids), 4)} for h in HALVES},
    "rows": [r for r in rows if r],
})
print("written", round(time.time() - t0), "s")
