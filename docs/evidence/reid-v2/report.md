# Recognition, second round: seven experiments, one frozen finalist, one fresh holdout

Question: when a person photographs a cat, can the app say which enrolled cat it is, and can it stay silent when the
cat is not enrolled?

## Verdict

**Experimental. The finalist is not shown to be better than the shipped pipeline on the things the project targets
measure, and neither system meets the targets.**

On the fresh holdout (46 photographs of 22 enrolled cats, 36 photographs of 36 cats that are not enrolled, gallery of
78 cats):

| Project target | Shipped pipeline (baseline) | Finalist F1 | Target met |
|---|---|---|---|
| Right cat among the suggestions / all known queries, at least 80% | 9 of 46 (20%) | 11 of 46 (24%) | neither |
| Unknown cats shown any suggestion / all unknown queries, at most 10% | 2 of 36 (6%) | 0 of 36 (0%) | both |
| Highlighted first candidate correct / all highlighted, unknown cats included, at least 90% | 3 of 3 | nothing highlighted: undefined | baseline on 3 decisions; F1 undefined |
| Known queries with a highlighted candidate / all known queries, at least 60% | 3 of 46 (7%) | 0 of 46 (0%) | neither |

What the holdout supports beyond its uncertainty, and what it does not:

- **Supported:** the head puts the right cat among the first three more often before any rejection: 41 of 46 against
  36 of 46 (paired 95% interval of the difference +2 to +22 percentage points; the same with the other gallery order).
- **Point estimates only (the interval includes zero):** first place 30 against 26 of 46; true suggestions as frozen
  11 against 9; true suggestions at the same unknown rate 18 against 9 (interval −7 to +31 points, 89% of resamples
  in favour).
- **Worse for F1:** it highlighted nothing on the holdout, where the baseline highlighted 3 (all correct).
- **Not met by either:** the 80% and 60% targets are far away. The limit is not ranking (the right cat is in the
  first three for 89% of known queries with the head) but telling an enrolled cat from an unknown look-alike.

F1 runs the same models as the shipped pipeline; its own steps measure 0.2 ms (head), about 2 ms (decision) and
37 ms (quality check) on a busy laptop (section B3, `latency.json`). It is delivered as a tested module with written steps for
switching it on and off (`eval/reid/v2/integration/INTEGRATION.md`); **the app does not import it**, so the running
scanner is the shipped pipeline, unchanged. Recommendation: keep the shipped pipeline active; treat F1 as an experimental option whose thresholds need
one more independent check before it replaces anything.

## Order of work, with times (UTC)

| When | What |
|---|---|
| 2026-12-24 19:12 | Audit of the shipped pipeline finished (`audit.json`) |
| 2026-12-24 19:24:08 | Fresh holdout manifest written and locked (`holdout-lock.json`, sha256 `12d24bfb…2081`). No model had been run on any holdout photograph |
| until 21:12 | Development experiments B0–B6 on the old "dev" and "final" partitions only |
| 2026-12-24 21:13:35 | Finalist frozen (`frozen-v2.json`): head, thresholds, coefficients, comparison |
| after the freeze | Holdout photographs prepared and embedded for the first time (a script lock refuses this earlier) |
| 2026-12-24 21:36:36 | Baseline, F1 and F2 run once on the holdout |
| 2026-12-24 21:38:15 | Recomputed after one correction to metric code (see "One correction after the run") |

Development-only work that finished after the freeze and could not influence it: the SigLIP rows for the second
development half, the latency measurements, a labelling fix in the failure breakdown ("face visible" had counted
every photograph), and the collection of `experiments.json`.

## 1. Audit of what was shipped (`audit.json`, `eval/reid/v2/a01-audit.ts`)

- **Reproduced.** From versioned files and cached vectors, the first round's headline for the shipped settings is
  reproduced exactly: raw top-1 51/73, top-3 65/73, right cat suggested 17/73, unknown cats shown a suggestion 10/93,
  highlighted 6 known (all correct) and 3 unknown.
- **End to end.** 24 photographs were run again from the raw file through the app's own path (sanitise, detector,
  crop, encoder): minimum cosine against the cache 0.999991.
- **Colour order, orientation, normalisation, feature.** RGB reaches the encoder (a BGR copy gives cosine 0.934, so a
  swap would show). EXIF orientation is applied before the encoder (0.997 with the tag honoured, 0.811 if ignored).
  Vectors are L2-normalised once. The app reads the CLS token; the patch mean is a different vector (cosine 0.625).
- **Resize.** Not a bug, a loss: the processor resizes the shorter side to 256 and centre-crops 224, which discards a
  median of 43% of the cat crop's area (90th percentile 58%). Tested as B1 "letterbox": no gain.
- **Mixed versions.** `api.match_refs` filters on model version and dimension, so vectors of different versions are
  never compared. One real defect: `MODELS.embed.version` is a fixed string, so setting `EMBED_MODEL` would store a
  different model's vectors under the old tag. Not triggered in this repository; fix listed in `INTEGRATION.md`.
- **Hashes and counts.** Code, configuration, model files and manifests are hashed in `audit.json` and again in
  `frozen-v2.json`. The app's and the evaluation's model files are byte-identical.

**Were the earlier headline numbers measured with identical settings, gallery and queries? Partly.**

- The five accuracy figures (65/73, 17/73, 10/93, 6/6, 6/73) come from one run, one gallery and one query set at the
  shipped thresholds.
- The gallery was not the app's gallery. The evaluation admitted three references per cat in turn from different
  capture sessions; the app's SQL takes the three oldest. On development data that difference is large for the
  shipped representation: 34 true suggestions of 148 with session order, 23 with the first three files.
- "6 of 6 highlighted correct" left out the 3 unknown cats that were also highlighted. Counted as the project target
  defines it, that is 6 of 9.
- The evaluation compares every photograph (whole frame when no cat is found, the most confident box when several
  are); the app answers "no cat" or asks the person to choose. 10 of 148 development known queries had no cat box.
- The 3.35 s latency figure comes from a separate load test, not from the recognition evaluation.
- The first round's "primary" numbers (mean-centred vectors, five references) are a different configuration and must
  not be mixed with the shipped ones.

## 2. The fresh holdout (`holdout-manifest-summary.json`, `holdout-duplicate-audit.json`)

Sampled from the 129 dataset identities that no earlier work had touched; 1,506 photographs (0.95 GiB) downloaded by
range requests from the dataset's public storage and CRC-checked. Duplicate audit before any role was assigned:
2 exact-copy pairs dropped; identities 0314 and 0317 excluded (near-identical photographs filed under both labels);
identity 0337 excluded (a photograph nearly identical to a development photograph). Capture sessions were assigned by
eye from contact sheets for 44 identities (34 more are single bursts by an automatic test); when in doubt, sessions
were merged. Roles follow the first round's rules: an enrolled cat's queries come only from sessions that give no
reference; unknown cats are never in the gallery.

| | Target | Obtained |
|---|---|---|
| Enrolled cats with held-out queries | | 22 (46 queries) |
| Enrolled cats with two or more held-out queries | 20 | **14: target not met** |
| Unknown cats | 30 | 36 (one photograph each) |
| Gallery | | 78 cats (22 enrolled + 56 distractors), 222 photographs at three per cat |

The reserve simply held too few cats with photographs from several distinct sessions. With 22 identities the
intervals below are wide; that is the main reason most holdout differences are point estimates.

## 3. Development experiments

Pool: the old "dev" and "final" partitions together, 148 known and 186 unknown queries, each half scored against its
own gallery of about 85 cats (random top-1 1.2%, top-3 3.5%). Every row uses the same queries. Rows are compared at
one unknown budget: 14 of 186 unknown queries (7.5%), which is what the shipped configuration lets through here.
Full table with every row: `experiments-table.md`; everything else: `experiments.json`.

| Exp. | Variant | Raw top-1 / top-3 of 148 | True suggestions at the unknown budget | Decision |
|---|---|---|---|---|
| B0 | Shipped pipeline (session-order references) | 101 / 131 | 35 (shipped thresholds: 34, unknown 14) | baseline |
| B0 | Same, first three files (the app's "oldest three") | 98 / 132 | 23 | shows the headline gallery was favourable |
| B0 | Colour histogram | 21 / 51 | 3 | floor of the scale |
| B1 | Whole frame instead of cat crop | 109 / 128 | 28 | no: more first places, fewer usable suggestions |
| B1 | Letterboxed crop (nothing cut off) | 100 / 123 | 30 | no |
| B1 | Face crop where a face is found, else cat crop | 108 / 129 | 39 | not adopted: within noise, needs a cascade |
| B1 | Quality rule (blur, exposure, subject size) | n/a | n/a | adopted as the "cannot assess" route (below) |
| B2 | Diverse three by vector | 95 / 129 | 25 | no: worse than session order, no better than oldest |
| B2 | Mean of best two (session three) | 102 / 123 | 29 | no |
| B2 | View-aware (face-to-face cosine where both show a face) | 107 / 128 | 34 | no |
| B2 | Five / all references (unequal caps, for scale) | 105 / 131, 105 / 127 | 29, 33 | no: false suggestions rise with true ones |
| new | **Head** on the shipped encoder (fitted on the other half) | **120 / 137** | 45 | **adopted** |
| B3 | DINOv2-base | 114 / 134 | 49 | not adopted: 3.9× file, about 2.3× encoder time |
| B3 | DINOv2-base + head | 125 / 141 | 43 | not adopted: no gain at the budget over small + head |
| B3 | SigLIP-base | 72 / 99 | 6 | no |
| B3 | DINOv2-small 8-bit (first half only, 75 known) | 51 / 67 vs 50 / 66 | 19 vs 18 | equal to fp32 on this half |
| B4 | Rerank shortlist by ORB inliers / patch tokens alone (head system) | 91 / 128, 46 / 97 | n/a | discarded: harmful |
| B4 | ORB inliers added to the global score | 124 / 137 | n/a | discarded as a reranker |
| B4 | ORB inliers of the first candidate as a decision input | unchanged | 0.46 against 0.36 (rates, cross-validated) | kept as experimental F2 |
| B5 | Decision model (score + lead) instead of a fixed threshold | unchanged | 0.37 against 0.31 with the head; 0.33 against 0.22 without | **adopted**, behind a similarity floor |
| B6 | Second photograph from another session, scores averaged | 0.87 against 0.82 top-1 (pairs) | 0.50 against 0.32 | reported separately; not frozen |

How to read the columns. "Raw" is before any rejection. "True suggestions at the unknown budget" for B0–B3 is the
number of known queries whose right cat is shown when the threshold is set, on the same queries, so that 14 unknown
queries pass: good for comparing rows, optimistic as a forecast. For B4–B6 the figures are rates from the stricter
protocol in which coefficients, thresholds and counts come from three disjoint groups of cats (60 random splits).

### B0 and the reference order

The shipped thresholds give 34 true suggestions of 148 with session-order references and 23 with the first three
files (unknown: 14 and 15). In 95% of paired resamples the first-three gallery is worse at the budget. The app
takes the oldest three, so its real behaviour is closer to the lower figure. With the head the two orders are
indistinguishable (45 and 45; first place 120 and 121).

### B1: crop and quality

- **Crop.** The cat crop stays. Whole frame wins first places (109 against 101) but loses at the budget (28
  against 35): backgrounds help ranking within a dataset and blur the line to unknown cats. Letterboxing changes
  nothing measurable. No lightweight permitted head detector was available in the app's runtime; the nearest
  substitute, OpenCV's frontal cat-face cascade, finds a face in 47% of photographs. Face-or-crop: 108 first places,
  39 at the budget (78% of paired resamples better than baseline). On top of the head it adds 2 queries (47 against
  45; 77% of resamples): not adopted. A user-drawn crop could not be evaluated offline (no human in the loop).
- **Quality rule** (`integration/quality.ts`, limits in `frozen-v2.json`). Refuses only extremes: subject under 96
  px, sharpness relative to the crop's own contrast under 0.012, an unlit frame (brightest 5% of the whole frame
  under 70), a washed-out frame. Of 1,603 development photographs: 1,597 accepted, 6 refused (4 blurred references,
  one of them also too small; 2 unlit unknown queries). No known query is refused. 81 photographs have a dark crop
  (mean under 60); 2 are refused, both for an unlit frame, where a rule on crop brightness would refuse all 81.
  Known queries with darker crops rank first 11 times of 13 for both systems. On the holdout the rule refused nothing.
  The dataset has too few genuinely poor photographs to measure refusals more finely, and no synthetic degradation
  test was run: that is a gap.

### B2: which references, how to combine them

Nearest reference beats mean-of-best-two in every pairing. A label-free "diverse three" chosen on the vectors does
not reproduce the benefit of real session spread (95 first places against 101; 25 against 35 at the budget). Showing
more references per cat raises true and false suggestions together. Decision: keep three references and the
nearest-reference rule; recommend an SQL change that prefers different days (`INTEGRATION.md`), which was not run
against the database here.

### The head (new in this round)

Photographs of one cat differ from each other mostly along a limited set of directions of the encoder's vector
(pose, framing, light). The head estimates those directions from identity-labelled development photographs and
shrinks them: 64 directions, one mean vector, 64 gains (`eval/reid/v2/lib/head.py`). In every development row the
head applied to one half was fitted on the other half only.

- First place 101 → 120 of 148 (paired interval +5 to +22 points; 100% of resamples). First three 131 → 137.
- At the budget with a plain threshold: 35 → 45 (interval −6 to +20 points; 86% of resamples). So the head alone
  clearly improves ranking and probably, not certainly, the open-set result.
- 32, 64, 128, 192 or all 384 directions and shrinkage 0.3 to 3 give the same result within noise; 64 was chosen as
  the smallest that ranks as well as the full version. Applied to the patch mean instead of the CLS token it fails.
- Scores of head vectors drift lower as the head is fitted on more photographs. The thresholds were set on scores
  from heads fitted on one half, so the head that is frozen is fitted on the first half only (816 photographs).

### B3: other encoders

Licences in `licences.md`. DINOv2-base is better than DINOv2-small without a head (114 against 101 first places; 49
against 35 at the budget, 96% of resamples) and equal to small + head once both have a head at the budget (43
against 45), for 3.9 times the file size and about 2.3 times the encoder time. SigLIP-base is much worse (72 first
places; its scores do not separate unknown cats at all). The published 8-bit DINOv2-small is equal to fp32 on the
first half; only that half had cached 8-bit vectors. DINOv2-small with registers was downloaded but not evaluated
(time on a shared machine). MegaDescriptor was not run: CC BY-NC 4.0, PyTorch-only weights.

Measured on a shared laptop under load (`latency.json`; medians of 36 timings each; treat ratios, not values):

| Encoder | Model file | Encoder pass, median (10th–90th percentile) | Load | Peak process memory |
|---|---|---|---|---|
| DINOv2-small fp32 (shipped; F1 uses it unchanged) | 84.4 MiB | 945 ms (626–1960) | 2.2 s | 450 MiB |
| DINOv2-small 8-bit | 23.3 MiB | 930 ms (481–1861) | 2.2 s | 389 MiB |
| DINOv2-base fp32 | 330.5 MiB | 2167 ms (1514–2642) | 4.8 s | 668 MiB |
| DINOv2-base 8-bit | 86.8 MiB | 2215 ms (1298–3521) | 2.0 s | 449 MiB |
| DINOv2-small with registers fp32 (timed only, accuracy not evaluated) | 84.4 MiB | 1072 ms (740–1683) | 2.0 s | 464 MiB |
| SigLIP-base fp32 | 354.6 MiB | 1346 ms (960–1927) | 4.1 s | 682 MiB |
| SigLIP-base 8-bit (timed only) | 94.9 MiB | 1214 ms (817–1701) | 1.9 s | 451 MiB |

Steps F1 adds: head 0.20 ms per vector (a 230 KiB table); decision rule 1.9 ms for 300 reference rows; quality check 37 ms median including two greyscale resizes.
Each encoder ran in its own process: 12 development cat crops, 3 timed passes after a warm-up, 36 timings. The machine was busy with other builds throughout, so the spread is wide (the shipped encoder ranges from 626 to 1,960 ms) and differences of 10–15% between rows, including fp32 against 8-bit, are not resolved. Peak memory is Node, sharp, onnxruntime and the model together.

### B4: reranking the shortlist

Five best cats, up to three references each. ORB keypoints with RANSAC inliers, and mutual nearest neighbours between
foreground patch tokens of the same forward pass. Reranking by either alone is harmful. Added to the global score
with a weight chosen on the other half, ORB gives 124 first places against 120 and patch tokens nothing. As an
input to the decision, ORB inliers of the first candidate raise true suggestions from 0.36 to 0.46 of known queries
at the same unknown rate; patch tokens do not help (0.34). Every pair had enough keypoints to be usable. Cost: about
150 ms per pair including keypoints (28 ms for matching alone) in Python on this machine.
**Node-side needs if pursued:** an OpenCV build with ORB, Hamming matching and RANSAC in the worker (for example its
WebAssembly build), about 26 KB of stored descriptors per reference, and a parity check against
`eval/reid/v2/lib/local.py`. None of that was installed or tested, so this variant is frozen as experimental **F2**.

### B5: the open-set decision

Two small logistic models on out-of-fold scores: "show" (is the right cat plausibly among the first three?) and
"accept" (is the first candidate reliable?), three numbers each. Coefficients, thresholds and counts come from three
disjoint groups of identities, 60 random splits.

| Inputs (head system) | True suggestions / known | Unknown shown | Highlight precision | Highlight coverage |
|---|---|---|---|---|
| Best score only (a fixed threshold) | 0.31 | 0.09 | 0.82 | 0.11 |
| Score + lead over the runner-up | 0.36 | 0.08 | 0.87 | 0.13 |
| + agreement across reference views | 0.37 | 0.08 | 0.87 | 0.13 |
| + image quality | 0.34 | 0.07 | 0.90 | 0.15 |
| Score + lead behind a similarity floor (frozen form) | 0.37 | 0.08 | 0.87 | 0.13 |

The lead over the runner-up carries the gain; agreement and quality add nothing reliable, so the two-input model was
kept. Without the head the same model takes the shipped representation from 0.22 to 0.33. No calibration rule for
the highlight reached 0.90 precision on unseen cats (0.87); it was frozen at the strictest rule with that warning
written into `frozen-v2.json`. Reliability tables and false-suggestion-against-recall curves are in
`experiments.json` under `B5_decision_model`. The model outputs are decision scores, never shown to a person, and
are not probabilities: the share of unknown cats in real use is not known.

### B6: a second photograph

The unknown-only cats have one photograph each, so this used a leave-one-cat-out protocol on the 44 enrolled cats
with queries from two or more sessions (346 ordered pairs; the same pairs are scored with the cat removed from the
gallery to make it unknown). Averaging the two photographs' scores, head system: first place 0.82 → 0.87, first
three 0.93 → 0.98 (interval +1 to +9 points), true suggestions at the budget with a lead-based gate 0.32 → 0.50
(interval +2 to +30 points). With a best-score gate the head system gains nothing (0.32 → 0.34) while the shipped
representation gains a lot (0.25 → 0.45): the effect depends on the gate. Asking only when the first photograph is
not confident would ask for 83% of known queries. Extra cost: one more upload, detection (median 2.0 s here) and
encoder pass. The pairs are the favourable case (different sessions); two frames of one moment would help less.
These numbers are not part of any single-photograph result, and no two-photograph threshold was frozen.

### Gallery size (`experiments.json` → `gallery_size`)

300 random galleries per half, thresholds kept from the full gallery.

| Gallery | System | Raw top-1 | True suggestions | Unknown shown |
|---|---|---|---|---|
| 6 cats (guest demo) | shipped | 0.93 (random 0.17) | 0.23 | 0.01 |
| 6 cats | head + frozen-form gate | 0.96 | 0.48 | 0.01 |
| 6 cats | head + lead-based model **without** a floor | 0.96 | 0.71 | **0.13** |
| about 85 cats | shipped | 0.68 | 0.23 | 0.08 |
| about 85 cats | head + frozen-form gate | 0.81 | 0.38 | 0.08 |
| 171 cats (stress, shipped representation only) | shipped | 87 of 148 | 34 of 148 | 26 of 186 (14%) |

Two things follow. A decision that leans on the lead over the runner-up becomes unsafe in a small gallery, because
with six cats almost every photograph has a large lead; the similarity floor in the frozen rule exists for that
reason and keeps unknown suggestions at 1% there. And every fixed threshold lets more unknown cats through as the
gallery grows: at 171 cats the shipped thresholds show a suggestion to 14% of unknown queries.

## 4. Failure analysis on development data (`experiments.json` → `failure_analysis_and_quality_rule`)

No query was excluded. Where the right cat is lost, of 148 known queries:

| Stage | Shipped | Head + frozen-form decision (out of fold) |
|---|---|---|
| Not in the first three (ranking) | 17 | 11 |
| In the first three but not first | 30 | 17 |
| In the first three but not shown (rejection gate) | 97 | 92 |
| Right cat shown | 34 | 45 |
| Unknown queries shown a suggestion (of 186) | 14 | 11 |

The gate is where almost everything is lost, for both systems. By condition (known queries; first place, right cat
shown; shipped → finalist candidate):

| Condition | Known queries | First place | Right cat shown |
|---|---|---|---|
| Detector found no cat (app would answer "no cat") | 10 | 7 → 7 | 2 → 4 |
| More than one cat found | 3 | 2 → 2 | 1 → 1 |
| Lowest quarter of sharpness | 37 | 28 → 32 | 9 → 14 |
| Subject fills under 20% of the frame | 15 | 10 → 12 | 2 → 4 |
| Low light | 3 | 3 → 3 | 1 → 1 |
| Dark crop | 13 | 11 → 11 | 4 → 4 |
| Face visible to the cascade | 76 | 48 → 60 | 17 → 18 |
| No face visible (side, back, far) | 72 | 53 → 60 | 17 → 27 |
| A look-alike is enrolled | 23 | 17 → 20 | 9 → 5 |
| The cat has fewer than three references | 11 | 3 → 6 | 0 → 1 |
| No close reference view | 37 | 12 → 20 | 0 → 1 |

Readings: blur, small subjects and dark coats are not where the losses are. Missing reference views are: when the
cat's own references are all far from the photograph, almost nothing is shown by either system. Enrolled look-alikes
are the one condition where the finalist shows fewer right cats than the shipped rule (5 against 9): its lead-based
gate closes when two enrolled cats are close. Conditions are measured, not hand-labelled ("angle" is the cascade,
"same coat" is closeness of references, "missing view" is the best similarity to the cat's own references).

## 5. The frozen configuration (`frozen-v2.json`)

- **Shared and unchanged:** sanitise to 1280 px, YOLOS-tiny cat box at 0.6 with 8% margin, DINOv2-small fp32 CLS
  vector, three references per cat, nearest reference.
- **Baseline:** floor 0.815, strong 0.85, margin 0.05 (`src/lib/identify.ts`).
- **F1 (primary finalist):** head `integration/head-v2.json` (sha256 in the frozen file), then: nothing below a best
  score of 0.5124; show when 4.3947·score + 9.0149·lead − 3.2026 ≥ 0.36; highlight when 5.0631·score + 12.0834·lead −
  4.0482 ≥ 2.5813; each listed candidate must itself reach 0.5124; quality refusals first.
- **F2 (experimental):** F1 plus log(1 + ORB inliers with the first candidate's references) as a third input.
- **Primary comparison, written before the holdout was opened:** baseline at its shipped thresholds against F1 at
  the thresholds above, same queries, same gallery photographs (three per cat in capture-session order); then the
  same at a matched unknown rate; improvement counts as supported only if the paired 95% identity-bootstrap interval
  at the matched rate lies above zero.

## 6. Holdout results (`holdout-metrics.json`)

Primary gallery: 78 cats, 222 reference photographs, session order. Random top-1 1.3%, top-3 3.8%. Intervals are 95%
percentile intervals over 4,000 resamples of identities.

| | Baseline | F1 | F2 (experimental) |
|---|---|---|---|
| Raw top-1 | 26 / 46 (38–74%) | 30 / 46 (47–84%) | as F1 |
| Raw top-3 | 36 / 46 (64–92%) | 41 / 46 (76–100%) | as F1 |
| Right cat shown / known | 9 / 46 = 20% (8–34%) | 11 / 46 = 24% (9–41%) | 15 / 46 = 33% (17–50%) |
| Unknown shown anything / unknown | 2 / 36 = 6% (0–14%) | 0 / 36 = 0% | 0 / 36 = 0% |
| Highlighted correct / all highlighted | 3 / 3 | 0 / 0: undefined | 2 / 2 |
| Highlighted known / known | 3 / 46 = 7% (0–17%) | 0 / 46 = 0% | 2 / 46 = 4% (0–11%) |
| Known queries shown only wrong cats | 2 | 1 | 0 |

Paired differences, finalist minus baseline, same resamples:

| Quantity | F1 − baseline | F2 − baseline |
|---|---|---|
| Raw top-1 (head) | +4 queries; −2 to +21 points; 93% of resamples higher | same |
| Raw top-3 (head) | +5 queries; **+2 to +22 points**; 99% | same |
| Right cat shown, as frozen | +2 queries; −7 to +16 points; 69% | +6 queries; **+2 to +26 points**; 99% |
| Unknown shown, as frozen | −2 queries; −14 to 0 points | −2 queries; −14 to 0 points |
| Highlight coverage, as frozen | −3 queries; −17 to 0 points | −1 query; −7 to 0 points |

At a comparable unknown budget (each system's gate re-set on the holdout unknown queries; a comparison, not a
setting anyone could have deployed):

| Budget | Baseline | F1 | F1 − baseline |
|---|---|---|---|
| The baseline's own rate here (at most 2 of 36 unknown) | 9 / 46, 2 unknown | 18 / 46, 1 unknown | +20 points; −7 to +31; 89% of resamples higher |
| 10% (at most 3 of 36 unknown) | 12 / 46, 3 unknown | 18 / 46, 1 unknown | +13 points; −9 to +33; 84% |

F1 reaches 18 only by dropping its show threshold entirely and keeping the similarity floor; only one unknown
photograph clears that floor, so F1 cannot use the rest of the budget. F2 has the same 18.

What happened to F1's thresholds: they were set for 7.5% unknown suggestions on development data and produced 0 of
36 here, with 11 right cats shown where the floor alone would have shown 18. They transferred safely but too
strictly, and the highlight rule, already known to be fragile, fired for no photograph. This is one holdout of 22
cats; the thresholds were not adjusted afterwards.

Secondary, same holdout:

- **First three references by file name** (the app's "oldest three"): baseline 11 / 46 shown, 2 / 36 unknown, 3 of 3
  highlighted; F1 11 / 46, 0 / 36, 2 of 2 highlighted; F2 16 / 46, 0 / 36. Raw: 24 → 29 first place (0 to +24
  points), 38 → 43 first three (+2 to +23 points). Matched at the baseline's rate: 12 against 19 (−2 to +28 points;
  94%). As frozen, F1 is level with the baseline here; F2's interval includes zero (−6 to +28 points).
- **Galleries of six** (300 draws, thresholds unchanged): baseline top-1 93%, right cat shown 20%, unknown shown 0%;
  F1 top-1 94%, right cat shown 36%, unknown shown 0%.
- **Stress gallery of 249 cats** (holdout plus all development cats as distractors): baseline top-1 19 / 46, top-3 27,
  shown 9, unknown shown 5 / 36 (14%); F1 top-1 26, top-3 35, shown 8, unknown shown 2 / 36 (6%). Caveat: half of
  those distractors were used to fit the head, so they are not unseen for F1.
- **Quality rule:** refused no holdout query. The detector found no cat in 1 query and two cats in 2.

### One correction after the run

The first output (`holdout-metrics.superseded-first-run.json`, kept) had an error in the code for the matched-budget
rows only: when fewer unknown queries were eligible than the budget allowed, queries below F1's similarity floor
were counted as shown, so F1's unknown rate in those rows read 100%. The fix (`lib/fast.py`, `matched_recall`)
changed that reported rate to 1 of 36 and nothing else; the script refuses to write unless every as-frozen count of
every system is identical to the first run, and they are. The systems, thresholds and queries were not touched.

## 7. What improved, what did not

- **Improved, supported on the holdout:** ranking before rejection (first three 36 → 41 of 46; interval above zero
  in both gallery orders). On development data the first-place gain is larger and firm (101 → 120 of 148).
- **Improved as a point estimate only:** right cat shown at the same or a lower unknown rate (as frozen 11 against 9
  with 0 against 2 unknown; matched 18 against 9). Development data, out of fold, gave 50 against 34 of 148 at the
  same 14 unknown (interval +3 to +18 points); the holdout is consistent with that and too small to confirm it.
- **Did not improve:** the highlight. Coverage went from 3 of 46 to 0 of 46 on the primary gallery. Development
  estimates of its precision on unseen cats were 0.87, under the 0.90 target, before the holdout was opened.
- **Unchanged:** the 80% and 60% targets are missed by a wide margin by every system tried, including the larger
  encoder on development data. Nothing here wins by rejecting almost everything: F1 shows more right cats than the
  baseline at every operating point reported.
- **Experimental F2 (ORB inliers)** is the only variant whose as-frozen gain on the primary gallery clears its
  interval (15 against 9; +2 to +26 points). It is one secondary result on 22 cats, it does not clear the interval
  with the other gallery order, and its Node implementation does not exist.

A second look at this holdout is no longer independent. Any change made after reading these results (for example
loosening F1's show threshold, which the matched rows suggest) needs a new set of cats before it can be claimed.

## 8. Remaining weaknesses

- **Open-set separation.** The right cat is in the first three for about nine known queries in ten, yet only about
  one in four to one in three can be shown at a 6–8% unknown rate. No experiment here changes that picture.
- **The holdout is small** (22 enrolled cats, 14 with two or more queries against a target of 20), from the same
  public dataset as the development data: same kind of photographs, different cats. Nothing here says how either
  system behaves on photographs taken in the neighbourhood, and no such labelled photographs were available.
- **Head scores are on their own scale** and drift with the data the head is fitted on. Thresholds must be
  re-checked whenever the head is refitted, and on real photographs before anyone relies on them.
- **Thresholds depend on gallery size.** Safe below about 85 cats, increasingly permissive above.
- **Look-alike pairs** are handled worse by the lead-based gate than by the shipped rule.
- **The highlight** is not reliable enough to carry meaning; the interface should treat every result as "possible".
- **The app admits the oldest three references**, which for the shipped representation is measurably worse than a
  spread over sessions; the proposed SQL change is untested against the database.
- **Not done:** a synthetic blur / darkness / size stress test of the quality rule; a user-drawn crop; DINOv2 with
  registers; 8-bit encoders beyond one half; a licensed animal re-identification encoder (the most promising
  untested option); any test of F2 in Node; the external web pages named in the brief were not fetched
  (`sources.md`).
- **Timings** were taken on a shared laptop with other builds running; they are medians of repeated runs and are
  only good for ratios.

## 9. Reproducing

Everything is under `eval/reid/v2/`; per-photograph files stay under `.data/reid/` (git-ignored). In order:
`a01-audit.ts` · `h01-sample-ingest.ts`, `h02-audit.ts`, `h03-split.ts` (holdout, locked) · `m01-models.ts` ·
`d01-embed.ts`, `b1-quality.ts`, `b1-face.py` (development features) · `e01-systems.py` … `e08-finalist.py`,
`e07-latency.ts`, `e09-collect.py` · `f01-freeze.py`, `f02-constants.py`, `f03-parity.py` · `h10-prepare.ts`,
`b1-quality.ts` and `d01-embed.ts` with `--partition holdout` · `h11-holdout.py`. The lock in `lib/lock.ts` and
`lib/pyenv.py` refuses every holdout step until `frozen-v2.json` names the locked manifest; `f01-freeze.py` and
`h11-holdout.py` refuse to run twice.
