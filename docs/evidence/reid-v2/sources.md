# External sources named in the brief: what was tried, what happened, what was decided

Scope note. This evaluation was allowed to download only the dataset, model files from huggingface.co and three
Python packages. The pages below were therefore **not fetched**; each entry works from the technique as the brief
states it. No vendor accuracy claim is repeated here, no user photograph left this machine, and no commercial
interface was copied. All numbers are from the development pool (148 known and 186 unknown queries) unless a line
says "holdout"; files are in this folder.

## Petco Love Lost — several different views per animal, varied backgrounds and sessions

- **Tried (B2).** Three references per cat chosen four ways: in turn from different capture sessions (the first
  round's order), the first three by file name (stand-in for the app's "oldest three approved"), three at random,
  and a label-free "diverse three" (farthest-point choice on the stored vectors). Also the mean of the best two
  references instead of the nearest, and five or all references for scale.
- **Result.** With the shipped representation the choice matters: session-spread references give 34 true
  suggestions of 148 at the shipped thresholds, the first three files 23, diverse-by-vector 25 (unknown cats shown:
  14, 15, 14). The vector-based "diverse" rule did not reproduce the benefit of real session spread. Mean of best
  two was worse in every pairing. More references per cat raised true suggestions and false ones together
  (cap 5: 41 true / 20 unknown; all: 46 / 22). With the head (below) the order no longer matters (45 vs 45 at the
  budget).
- **Decision.** Keep the cap of three and nearest-reference scoring. Do **not** ship vector-based diverse selection.
  Recommend (not measured in the app) that `api.match_refs` prefer references from different days before taking a
  second from the same day; this is the app-side equivalent of "session order" and costs one `order by` change.
  Enrolment guidance should ask for different days and views; that is an interface matter.

## Petnow — capture guidance, lighting and sharpness feedback

- **Tried (B1).** Bounded quality measurements with no learned model (`integration/quality.ts`): sharpness relative
  to the crop's own contrast, subject size in pixels and as a share of the frame, brightness percentiles of the whole
  frame. Hard refusal only for extremes; everything else is advice that never blocks a comparison. Nothing asks a
  person to approach, touch or lure a cat; an existing photograph is always acceptable input.
- **Result.** Of 1,603 development photographs the rule refuses 6 (4 blurred references, one of them also tiny, and
  2 unlit unknown queries); no known query is refused. 81 photographs have a dark crop (mean brightness below 60);
  the rule refuses 2 of them, both because the whole frame is unlit, where a rule on crop brightness would refuse
  all 81. Known queries with darker crops (mean below 80) rank first as often as the rest (11 of 13 against 90 of 135 for the
  baseline). Adding the quality measures to the decision model did not help (true suggestions 0.34 against 0.36).
- **Decision.** Ship the refusal rule as the "cannot assess" route and the advice strings; do not use quality as a
  score input.

## Wild Me Codex — side-by-side comparison, explicit rejection, a no-candidate state

- **Tried.** The decision rule returns four separate outcomes (`integration/decision.ts`): cannot assess, no clear
  match (with the nearest cats available only as "similar-looking", as today), up to three possible candidates, and a
  highlighted suggestion. Each candidate carries its best reference photograph id so the interface can show the
  person's crop beside it and switch references.
- **Result / decision.** Interface work is outside this evaluation's folders. No marking descriptions are generated
  by a model anywhere in this work.

## WildFusion — calibrated global similarity plus local correspondences

- **Tried (B4, B5).** A cheap shortlist version only: for the five best cats, ORB keypoints with RANSAC inliers on
  the cat crop, and mutual nearest neighbours between DINOv2 patch tokens restricted to foreground tokens. Tested as
  a reranker, as a term added to the global score, and as an input to the open-set decision. "Calibration" was
  tested as a small logistic decision model on out-of-fold scores.
- **Result.** Reranking by local evidence alone is harmful (ORB: first-place hits 120 → 91; tokens: 120 → 46).
  Adding ORB inliers to the global score with a weight chosen on the other half: 120 → 124 first, 137 → 137 in the
  first three. Patch tokens add nothing in any role. ORB inliers of the first candidate **as a decision input** is
  the one clear gain: true suggestions 0.36 → 0.46 of known queries at the same unknown rate (0.08), highlighted
  coverage 0.13 → 0.19. Cost: about 150 ms per pair including keypoint extraction (Python/OpenCV on a loaded laptop),
  3 pairs per query for the decision input, plus stored descriptors (about 26 KB per reference).
- **Decision.** Discard patch-token matching and every reranker. Keep ORB-as-decision-input as the frozen
  **experimental** system F2, run on the holdout beside the finalist, not shipped: it needs an OpenCV build in the
  Node worker, which this work was not allowed to install or test.

## PetFace — identification in a gallery versus verification of unseen individuals

- **Tried.** The two questions are measured separately everywhere: raw top-1/top-3 (identification in the gallery)
  and open-set rates with unknown identities that are never in the gallery (verification). The decision model has
  two separate outputs: "the right cat is plausibly in the first three" and "the first candidate is reliable". A
  face/head crop (OpenCV cat-face cascade, found in 47% of photographs) was tested as an input view (B1).
- **Result.** Open-set separation, not ranking, is the bottleneck: the right cat is in the first three for 137 of
  148 known queries with the head, but only about a third can be shown without exceeding the unknown budget. Face
  crop: first place 101 → 108 without the head and 120 → 121 with it; not distinguishable from no change.
- **Decision.** No PetFace data or weights were used (access and licence terms were not reviewed). Face crop not
  adopted: a second encoder pass and a cascade for no measurable gain.

## wildlife-tools / wildlife-datasets / MegaDescriptor

- **Tried.** The evaluation design follows the closed-set / open-set split those tools use; none of their code was
  installed (PyTorch is outside the allowed installs). MegaDescriptor-T-224: licence record read from
  huggingface.co: **CC BY-NC 4.0**, weights published as `pytorch_model.bin` only.
- **Result.** Not run. Instead of an animal re-identification encoder, B3 compared permitted general-purpose
  encoders on the same split: DINOv2-base (Apache-2.0) and SigLIP-base (Apache-2.0), next to the round-one CLIP and
  MobileNetV4 rows. DINOv2-base ranks better than DINOv2-small (first place 114 against 101 of 148) at 3.9 times the
  file size; SigLIP is clearly worse (see `experiments-table.md`).
- **Decision.** MegaDescriptor must not be shipped and was not used. The gain that a re-identification model would
  be expected to bring was instead sought with a small supervised **head** on the permitted encoder, fitted on
  identity-labelled development photographs (CC BY 4.0): first place 101 → 120 of 148, the largest single effect
  in this round. A properly licensed animal re-identification encoder remains the most promising untested option.
