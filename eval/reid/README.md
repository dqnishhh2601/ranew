# Individual cat re-identification — evaluation

Can the app's "Identify" feature tell which **individual** cat is in a photograph, when the photograph was taken on a different occasion from every reference photograph of that cat, and can it stay quiet for a cat it has never seen?

This folder holds the whole evaluation as commands that can be re-run. Results, the dataset and licence record, the frozen configuration and the recommendation for the app are in `docs/evidence/reid/`.

- Dataset: Cat Individual Images (Kaggle `timost1234/cat-individuals`), CC BY 4.0 as declared by its uploader. See `docs/evidence/reid/dataset-and-licence.md`.
- Nothing here needs an account, a key, a GPU or Docker. About 1.8 GB of photographs and 0.6 GB of model files are downloaded into `.data/reid/` (git-ignored).
- The scripts import the app's own code for the parts under test: `sanitiseImage` (`src/server/images.ts`), the detector, crop and encoder (`worker/models.ts`) and the ranking rule (`src/lib/identify.ts`). They change no file outside `eval/reid/`, `docs/evidence/reid/` and `.data/reid/`.

## Commands, in order

Run from the repository root with Node 24. Each step reads the previous step's output and skips work already cached on disk.

```bash
# 0. Model files → .data/reid/models (copies the app's two models when present, fetches the other candidates from huggingface.co)
npx tsx eval/reid/00-models.ts

# 1. Obtain the data. Reads the archive's file list (names, sizes, CRC-32) over HTTP range requests; ~1 MB
npx tsx eval/reid/01-listing.ts
#    Seeded sample: downloads only the sampled photographs (2,889 files, 1.8 GB), CRC-checked
npx tsx eval/reid/02-ingest.ts

# 2. Duplicate audit: sha256, pHash and dHash for every photograph, all pairs compared
npx tsx eval/reid/03-audit.ts

# 3. Split BY CAPTURE SESSION, on the raw files, before any preprocessing → manifests/manifest.{dev,final}.json
#    Stops and lists identities that still need a session annotation in sessions.manual.json
npx tsx eval/reid/04-split.ts

# 4. Development partition: the app's sanitise → detector → crop, then embeddings for every candidate encoder
npx tsx eval/reid/05-prepare.ts --partition dev
npx tsx eval/reid/06-embed.ts   --partition dev

# 5. Cold/warm time and peak memory, one fresh process per encoder
npx tsx eval/reid/07-latency.ts

# 6. Model comparison on development data only
npx tsx eval/reid/08-benchmark.ts
npx tsx eval/reid/08b-imbalance.ts       # direct test of bias toward cats with more reference photographs

# 7. FREEZE: applies the pre-declared selection rule and writes frozen.json (refuses to overwrite it)
npx tsx eval/reid/09-freeze.ts
npx tsx eval/reid/10-final.ts --rehearsal   # optional: the final script on DEVELOPMENT data, written to .data/reid/work/rehearsal (not evidence)

# 8. Final partition — refused until frozen.json exists and names the final manifest's sha256.
#    Only the frozen encoder(s) and the colour baseline may be run on it.
npx tsx eval/reid/05-prepare.ts --partition final
npx tsx eval/reid/06-embed.ts   --partition final
npx tsx eval/reid/10-final.ts            # runs ONCE: refuses when final-metrics.json already exists

# 9. Metrics export → docs/evidence/reid
npx tsx eval/reid/11-evidence.ts
npx tsx eval/reid/10-final.ts --render   # only rebuilds report.md from the stored metrics
```

Helpers used for the manual steps (they write outside the repository and are not part of the measured pipeline):

```bash
npx tsx eval/reid/tools/contact-sheet.ts <out-dir> <identity> [<identity> ...]   # one sheet per identity, for session annotation
npx tsx eval/reid/tools/pair-sheet.ts <out-file.jpg> <a> <b> [<a> <b> ...]        # borderline pairs side by side
npx tsx eval/reid/tools/smoke.ts [encoder-key ...]                               # load an encoder and embed three photographs
npx tsx eval/reid/tools/parity.ts                                                # evaluation encoder path == the app's worker.embedImage()
npx tsx eval/reid/tools/eigen-check.ts                                           # self-check of the eigen-decomposition in lib/transform.ts
npx tsx eval/reid/tools/dev-scores.ts [encoder] [view] [feature] [cap]           # development score distributions, known vs unknown
```

## What each step guarantees

| Step | Guarantee |
|---|---|
| Ingest | The sample is drawn by seed from the archive's file list before any photograph is seen. Development and final identities are disjoint. Identities whose folders share byte-identical photographs with another folder (label conflicts, found from the archive's CRC-32 list) are excluded from every role. |
| Audit | Exact copies are dropped. A near-duplicate pair must lie inside one capture session, so it can never sit on both sides of the split; the split stops if one would. Borderline pairs that cross the split are listed with a resolution. |
| Split | By capture session, on raw files. A query never shares a session with any reference. Unknown identities have no photograph in the gallery. Reference admission order under a cap is fixed by seed. |
| Sessions | The dataset has no EXIF, no original file names and no timestamps, so sessions cannot come from metadata. They were annotated by eye from contact sheets, before any model was run, and are recorded in `sessions.manual.json` with the rule used (when unsure: merged, which removes queries rather than creating easy ones). |
| Benchmark | Reads the development partition only. Thresholds are chosen by a rule written down in `lib/protocol.ts`; cross-validation over identities keeps the comparison from being flattered by threshold fitting. A post-processing of the vector is a candidate only if its thresholds carry over to a gallery it was not fitted on (cross-fitted check). |
| Freeze | `frozen.json` records model, dtype, feature, post-processing (with the sha256 of its stored transform in `transforms/`), crop, reference cap, ranking rule, thresholds, quality gates, the sha256 of the final manifest and a timestamp. It is never rewritten. When the selected configuration is not the app's current one, the app's current one is frozen beside it as a secondary configuration, so that both get unbiased final numbers from the one final run. The verdict is the primary's. |
| Final | `05-prepare`, `06-embed` and `10-final` refuse the final partition unless `frozen.json` exists and matches the manifest. A transform is never fitted on the final partition. `10-final` refuses to run twice. Anything computed beyond the frozen configurations is labelled exploratory in the report. |

## Files

| Path | What |
|---|---|
| `lib/protocol.ts` | The pre-declared protocol: floor rule, accept rule, model-selection rule, post-processing rule, cap rule, cross-validation, quality gates |
| `lib/transform.ts` | Fixed linear post-processing of a feature vector (mean removal, PCA whitening) and its fitting |
| `lib/metrics.ts` | Ranking through the app's `rankCandidates`, metric definitions, bootstrap by identity |
| `lib/runtime.ts` | Sanitise → detect → crop exactly as `worker/models.ts` does, and the encoder loaders |
| `lib/encoders.ts` | The candidate encoders with repository, weights, licence and feature layer |
| `lib/remote-zip.ts`, `lib/conflicts.ts`, `lib/audit.ts`, `lib/manifest.ts`, `lib/frozen.ts`, `lib/common.ts`, `lib/exif.ts` | Archive reading, label-conflict detection, hashing types, manifest types, the freeze guard, paths and helpers |
| `sessions.manual.json` | Manual capture-session annotation, its rule, label doubts and the borderline-pair review |
| `manifests/manifest.{dev,final}.json` | Per-photograph manifests: dataset-relative file name, sha256, identity, role, session |
| `frozen.json` | The frozen configuration |
| `transforms/` | The stored transform of the frozen configuration: a 384-number mean vector, an aggregate over 648 development reference photographs of the dataset (CC BY 4.0, attribution in `docs/evidence/reid/dataset-and-licence.md`) |

## Metric definitions

- **Raw top-1 / top-3**: the true cat is first / among the first three identities by score, no threshold.
- **Known top-3 after abstention**: the true cat is among the suggestions actually shown (score at or above the floor, at most three), over ALL known queries. A query shown nothing is a miss.
- **Unknown false-suggestion rate**: unknown queries shown at least one suggestion, over all unknown queries.
- **Accepted top-1 precision**: among known queries whose first suggestion is a "closer match" (score at or above `strong` and clear of the second shown suggestion by `margin`), the share that are right. **Known coverage** is how many known queries get a closer match at all.
- **Random baseline**: 1/G and 3/G for a gallery of G identities.
- **95% intervals**: percentile bootstrap, 2,000 resamples of identities (with all their queries), gallery fixed.

## Suggested package.json scripts

This evaluation does not edit `package.json`. These lines can be added to its `"scripts"`:

```json
"reid:models": "tsx eval/reid/00-models.ts",
"reid:listing": "tsx eval/reid/01-listing.ts",
"reid:ingest": "tsx eval/reid/02-ingest.ts",
"reid:audit": "tsx eval/reid/03-audit.ts",
"reid:split": "tsx eval/reid/04-split.ts",
"reid:prepare": "tsx eval/reid/05-prepare.ts",
"reid:embed": "tsx eval/reid/06-embed.ts",
"reid:latency": "tsx eval/reid/07-latency.ts",
"reid:benchmark": "tsx eval/reid/08-benchmark.ts && tsx eval/reid/08b-imbalance.ts",
"reid:freeze": "tsx eval/reid/09-freeze.ts",
"reid:final": "tsx eval/reid/10-final.ts",
"reid:evidence": "tsx eval/reid/11-evidence.ts"
```

`reid:prepare` and `reid:embed` take `-- --partition dev` or `-- --partition final`.

## Limits of reproduction

- The download endpoint hands out a signed URL that expires after a few minutes; `02-ingest.ts` asks for a fresh one when needed. If Kaggle changes or withdraws the anonymous endpoint, the data step needs a Kaggle account and that would have to be recorded.
- Session annotation is a human judgement. Re-running `04-split.ts` reproduces the manifests from `sessions.manual.json`; it does not re-derive the judgement.
- Time and memory figures depend on the machine and on what else it is running.

## Outcome of the run recorded in this repository

Frozen 2026-12-24T14:49:34Z; final evaluation run once at 2026-12-24T15:35:53Z. Verdict: **experimental** (quality gates missed). Results: `docs/evidence/reid/report.md`. What the app should do about it: `docs/evidence/reid/recommendation.md`. The final partition has now been used once; a later change to the model or thresholds needs a new final set to be judged fairly.
