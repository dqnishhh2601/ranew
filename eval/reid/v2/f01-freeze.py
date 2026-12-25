"""Freeze the finalist. Run once, after the development experiments and before the holdout is touched.

  python eval/reid/v2/f01-freeze.py   → eval/reid/v2/frozen-v2.json, eval/reid/v2/integration/head-v2.json,
                                         docs/evidence/reid-v2/frozen-v2.json (a copy)

Refuses to run twice. After this file exists, lib/lock.ts and lib/pyenv.py let the holdout scripts run.
"""
import datetime, hashlib, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import numpy as np
from pyenv import EVID, HOLDOUT_MANIFEST, ROOT, V2, read_json, write_json
from core import rates, rounded
from fast import Arr, fixed_masks, masks_counts
from finalist import SPECS, features, freeze
from head import fit_head, head_to_json, training_set
from limits import QUALITY_LIMITS
from local import ORB_PARAMS
from systems import HEAD, build, pool

OUT = os.path.join(V2, "frozen-v2.json")
if os.path.exists(OUT):
    raise SystemExit("frozen-v2.json already exists. The freeze happens once.")
sha = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()
lock = read_json(os.path.join(V2, "holdout-lock.json"))
assert sha(HOLDOUT_MANIFEST) == lock["manifest_sha256"], "the holdout manifest is not the locked one"
SHIPPED = {"floor": 0.815, "strong": 0.85, "margin": 0.05}
E08 = read_json(os.path.join(EVID, "parts", "e08-finalist.json"))   # the highlight calibration rule chosen on development data

base, _ = build()
AB = Arr(base)
cb = masks_counts(AB, fixed_masks(AB, np.arange(AB.n), **SHIPPED))
BUDGET = cb["unknown_any_suggestion"] / cb["unknown"]
head_scored, galleries = build(head=HEAD)
AH = Arr(head_scored)
systems = {}
for name, spec in SPECS.items():
    F, y_show, y_acc, _ = features(head_scored, galleries, lambda sc: pool(sc.pool).quality.get(sc.key), spec)
    rule = E08["candidates"][name]["highlight_calibration_rule_chosen"]
    params, oof = freeze(AH, F, y_show, y_acc, spec, BUDGET, rule["min_precision"], rule["stable"])
    c = masks_counts(AH, oof)
    systems[name] = {"decision": params, "development_out_of_fold_counts": c, "development_out_of_fold_rates": rounded(rates(c))}

# the head that ships: fitted on the FIRST development half only (see 'why_first_half')
P = pool("dev")
X, y = training_set(P, P.vectors("dinov2-small.fp32", "crop"))
head = fit_head(X, y, HEAD["lam"], HEAD["m"])
head_path = os.path.join(V2, "integration", "head-v2.json")
write_json(head_path, head_to_json(head, "first development half (old 'dev' partition): every manifest photograph, identity labels only"), indent=None)

enc = read_json(os.path.join(EVID, "model-files.json"))
code = sorted([os.path.join("eval/reid/v2/lib", f) for f in os.listdir(os.path.join(V2, "lib"))] + [os.path.join("eval/reid/v2", f) for f in os.listdir(V2) if f.endswith((".py", ".ts"))] + ["worker/models.ts", "src/lib/identify.ts", "src/server/ai/identify.ts", "src/server/images.ts"])
frozen = {
    "frozen_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    "status": "FROZEN before any model was run on a holdout photograph. Nothing below may change; anything tried after the holdout is opened is exploratory and is labelled so.",
    "holdout_manifest_sha256": lock["manifest_sha256"], "holdout_locked_at": lock["locked_at"],
    "development_pool": {"halves": ["dev", "final"], "known_queries": cb["known"], "unknown_queries": cb["unknown"], "manifests_sha256": {h: sha(os.path.join(ROOT, "eval", "reid", "manifests", f"manifest.{h}.json")) for h in ("dev", "final")}},
    "unknown_budget": {"value": round(BUDGET, 4), "rule": "the shipped configuration's unknown false-suggestion rate on the pooled development unknown queries", "counts": [cb["unknown_any_suggestion"], cb["unknown"]]},
    "shared_pipeline": {
        "sanitise": "src/server/images.ts sanitiseImage(buffer, { maxEdge: 1280 }): rotate by EXIF, strip metadata, re-encode JPEG",
        "detector": "worker/models.ts: YOLOS-tiny on a copy with longest edge 512, cat boxes with score >= 0.6, non-maximum suppression, most confident box, margin 0.08; whole frame when no cat is found (the evaluation still compares; the app answers 'no cat found')",
        "encoder": {"repo": "Xenova/dinov2-small", "file": "onnx/model.onnx", "dtype": "fp32", "sha256": enc["Xenova/dinov2-small/onnx/model.onnx"]["sha256"], "licence": "Apache-2.0", "input": "processor: resize shortest side to 256 (bicubic), centre crop 224, ImageNet normalisation, RGB", "feature": "CLS token of last_hidden_state, L2-normalised (384 numbers)"},
        "gallery": {"references_per_cat": 3, "aggregation": "nearest reference (maximum cosine over the cat's admitted references)"},
    },
    "baseline": {"name": "B0: the shipped pipeline", "representation": "encoder vector as is", "decision": {"rule": "src/lib/identify.ts rankCandidates()", **SHIPPED, "maxCandidates": 3},
                 "development_counts_at_shipped_thresholds": cb},
    "finalist": {
        "name": "F1", "status": "primary",
        "representation": {"head": {"file": "eval/reid/v2/integration/head-v2.json", "sha256": sha(head_path), **head["meta"], "apply": "y = (x − mean) − Σ_i (1 − gain_i)·((x − mean)·direction_i)·direction_i, then L2-normalise (lib/head.py apply_head; integration/head.ts applyHead)",
                                    "fitted_on": "the first development half only (816 photographs of 180 identities, identity labels only)",
                                    "why_first_half": "the decision thresholds below were set on scores produced by heads fitted on ONE half and applied to the other. Scores drift lower as a head is fitted on more photographs (measured before the freeze: the unknown-score threshold fell from 0.620 to 0.581 as the fitting set grew from 409 to 816 photographs), so a head fitted on both halves would not match its thresholds. The head that ships is therefore one of the two heads whose scores were calibrated."}},
        "decision": systems["F1"]["decision"],
        "decision_rule": ["cannot_assess: no cat found, or the quality rule refuses the photograph (quality_limits)", "no_clear_match: best score below similarity_floor, or show score below show_threshold",
                          "possible: otherwise; up to three cats whose own score reaches similarity_floor are listed as possible candidates", "suggested: as 'possible', and the accept score reaches accept_threshold: the first candidate is highlighted"],
        "scores_are_not_probabilities": "show and accept are weighted sums compared with thresholds; they are never shown to a person",
        "development_out_of_fold": {"counts": systems["F1"]["development_out_of_fold_counts"], "rates": systems["F1"]["development_out_of_fold_rates"]},
        "highlight_calibration": {**E08["candidates"]["F1"]["highlight_calibration_rule_chosen"], "meaning": "lowest accept threshold whose highlighted set reaches min_precision on out-of-fold development scores (unknown cats counted as errors) there and at every stricter threshold with five or more highlighted decisions",
                                  "development_warning": "in the three-way Monte-Carlo estimate no calibration rule reached 0.90 precision on unseen identities (0.87); the highlight is frozen at the strictest rule and is NOT expected to meet the 0.90 target"},
    },
    "secondary_system": {
        "name": "F2", "status": "experimental: needs an OpenCV build in the worker and stored ORB descriptors for each reference; frozen and run on the holdout alongside F1, never as the primary comparison",
        "representation": "as F1", "local_evidence": {"what": "ORB keypoints on the cat crop, ratio test, RANSAC similarity transform; the best inlier count between the photograph and the (up to three) references of the FIRST candidate; input = log(1 + inliers)", **ORB_PARAMS},
        "decision": systems["F2"]["decision"], "development_out_of_fold": {"counts": systems["F2"]["development_out_of_fold_counts"], "rates": systems["F2"]["development_out_of_fold_rates"]},
    },
    "quality_limits": QUALITY_LIMITS,
    "holdout_protocol": {
        "run_once": "baseline, F1 and F2 are each run once on the holdout by h11-holdout.py; the output is written with a timestamp and never regenerated with different settings",
        "primary_comparison": "baseline at its shipped thresholds against F1 at the thresholds above, on the same holdout queries and the same gallery photographs: three references per cat in capture-session order (the first evaluation's order). Primary metric: true known suggestions after rejection / all known queries, read together with unknown queries shown any suggestion / all unknown queries.",
        "comparable_unknown_budget": "because frozen thresholds need not land on the same unknown rate, each system's gate is ALSO re-thresholded on the holdout unknown queries so that at most the baseline's observed unknown rate passes (and again at 10%); this uses holdout unknown scores and is labelled as a matched-budget comparison, not as a deployable setting",
        "improvement_is_supported_when": "the 95% paired identity-bootstrap interval (4,000 resamples; known and unknown identities resampled separately) of F1 − baseline in the true-known-suggestion rate at the matched budget lies above zero; otherwise the result is reported as a point estimate only",
        "secondary": ["the same comparison with the three references that come first by file name (stand-in for the app's 'oldest three approved')", "F2", "raw top-1 and top-3", "galleries of 6 cats (300 draws)", "a stress gallery: holdout gallery plus all 171 development identities as distractors", "a random top-k baseline"],
        "project_targets": {"true known suggestions / known": ">= 0.80", "unknown queries shown any suggestion / unknown": "<= 0.10", "highlighted correct / all highlighted (unknown cats included)": ">= 0.90; undefined when nothing is highlighted", "highlighted known / known": ">= 0.60"},
        "bootstrap": {"unit": "identity", "resamples": 4000, "seeds": {"intervals": 20261225, "paired": 20261226}},
    },
    "code_sha256": {p.replace("\\", "/"): sha(os.path.join(ROOT, p)) for p in code if os.path.exists(os.path.join(ROOT, p))},
    "development_evidence": "docs/evidence/reid-v2/parts/*.json (e01 … e08); selection rule in eval/reid/v2/lib/protocol2.py",
}
write_json(OUT, frozen)
write_json(os.path.join(EVID, "frozen-v2.json"), frozen)
print("frozen at", frozen["frozen_at"]); print("F1", systems["F1"]["decision"]); print("F2", systems["F2"]["decision"])
print("head:", head["meta"], "file bytes", os.path.getsize(head_path))
