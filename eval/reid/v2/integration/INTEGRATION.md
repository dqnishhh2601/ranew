# Putting the frozen finalist (F1) into the app

Nothing in `src/`, `worker/` or `db/` was changed by the evaluation. This file lists the exact changes an engineer
would make, in order, and how to switch them off again. Status of F1: **Experimental**. Read the verdict in
`docs/evidence/reid-v2/report.md` before enabling it for anyone.

What the one holdout run showed (46 known, 36 unknown queries, 78 cats): shipped rule 9 right cats shown, 2 unknown
cats shown a suggestion, 3 highlighted (all correct); F1 11 shown, 0 unknown, **nothing highlighted**. Only the
ranking gain before rejection (right cat in the first three: 41 against 36) is clear of its uncertainty. So with F1
switched on, expect nearly every result to arrive as "possible" rather than "suggested" (with the app's oldest-three
reference order F1 highlighted 2 of 46, both correct); the interface must not depend on a highlight. The thresholds were not adjusted after the holdout and must not be without a new set of cats.

What F1 changes, in one sentence: the encoder, detector, crop and the cap of three references stay as they are; a
fixed linear correction (the "head") is applied to every vector, and the three fixed thresholds of
`rankCandidates()` are replaced by a rule that also looks at the lead over the runner-up.

## Files in this folder

| File | What it is | Used at run time |
|---|---|---|
| `head.ts` | `parseHead()`, `applyHead()`: the linear correction | worker |
| `head-v2.json` | the head's numbers: mean (384), 64 directions × 384, 64 gains; 230 KiB; sha256 in `constants.ts` | worker (read once at start) |
| `scoring.ts` | `scoreCats()`, `scoreFeatures()`, `fuseTwoPhotographs()` | server |
| `decision.ts` | `decide()` → `cannot_assess` / `no_clear_match` / `possible` / `suggested` | server |
| `quality.ts` | `measureQuality()`, `judgeQuality()` | worker or server (needs greyscale pixels from sharp) |
| `references.ts` | `selectReferences()` ("oldest" = today's rule; "diverse" was measured and is **not** recommended) | not needed for F1 |
| `constants.ts` | generated from `frozen-v2.json`: `IDENTIFY_V2`, `QUALITY_LIMITS`, `EMBED_VERSION_V2`, `HEAD_SHA256` | both |
| `examples.test.ts` | tests by example; includes a check of `applyHead` and `decide` against the Python evaluation code (`parity.json`) | `npx tsx eval/reid/v2/integration/examples.test.ts` or vitest |

Model files: unchanged. `Xenova/dinov2-small` `onnx/model.onnx` (84.4 MiB, Apache-2.0, sha256 `83141175…79ea`) and
`Xenova/yolos-tiny` (25.0 MiB, Apache-2.0). No new model, no new npm package. `head-v2.json` is derived from a
CC BY 4.0 dataset (attribution in `docs/evidence/reid-v2/licences.md`) and contains no photograph and no
per-photograph vector.

## 1. `worker/models.ts`

1. Copy `head.ts` and `head-v2.json` next to the worker (for example `worker/head.ts`, `worker/head-v2.json`) and
   load the head once: `const head = parseHead(JSON.parse(readFileSync(headPath, "utf8")))`. Check its sha256 against
   `HEAD_SHA256` at start and refuse to start on a mismatch.
2. In `embedImage()`, for `pooling === "cls"` only, when the switch (section 5) is on:
   `return { model: EMBED_VERSION_V2, vector: applyHead(head, l2(cls)) }`.
   The input of `applyHead` is the L2-normalised CLS vector exactly as returned today; its output is unit length.
3. The version tag **must** change (`EMBED_VERSION_V2 = "dinov2-small.fp32.cls.catcrop-v3+head-v2"`). Head vectors
   and plain vectors are not comparable; `api.match_refs` already filters on `model_version`, which is what keeps
   them apart.
4. Found in the audit, independent of F1: `MODELS.embed.version` is a fixed string, so setting `EMBED_MODEL` changes
   the model without changing the tag. Derive the tag from the model id, or reject an `EMBED_MODEL` that does not
   match the tag.
5. Optional, for the "cannot assess" route: return the quality measurements from `analyseImage()`
   (`measureQuality(await grey(crop), await grey(frame), cropSize, frameSize)` where `grey` is
   `sharp(jpeg).greyscale().resize(256, 256, { fit: "inside" }).raw()`), so the server can call `judgeQuality`.

## 2. Stored vectors (`public.photo_embeddings`)

Every approved reference needs a vector under the new tag before F1 can be switched on for a neighbourhood. The
head is applied to the stored plain vector; **no photograph has to be decoded or embedded again**:

- one-off backfill job: for each row with `model_version = 'dinov2-small.fp32.cls.catcrop-v3'` and `state = 'ready'`,
  insert a row with `model_version = EMBED_VERSION_V2`, `embedding = applyHead(head, embedding)`, same `dims` (384).
  About 0.1 ms per vector in Node. Keep the old rows: they are the rollback.
- `api.store_embedding` is unchanged; while both versions are live the worker stores both vectors for a new
  reference (the second one costs one `applyHead`).

## 3. `api.match_refs` (SQL)

No change is required for F1: it already takes `p_model`, filters on it, and caps at three references per cat.

Recommended separately (measured only for the shipped representation, where it gives 34 instead of 23 true
suggestions of 148 at the same thresholds): prefer references from different days. Replace the window order

```sql
row_number() over (partition by p.cat_id order by p.created_at, p.id) as k
```

with a two-step order that first takes the oldest reference of each calendar day, then the rest:

```sql
row_number() over (
  partition by p.cat_id
  order by row_number() over (partition by p.cat_id, (p.created_at at time zone 'UTC')::date order by p.created_at, p.id),
           p.created_at, p.id) as k
```

(PostgreSQL does not allow a window function inside another window's `order by`; compute the inner
`row_number()` in a sub-select first.) This was **not** run against the database in this work: the evaluation's
"capture-session order" is its offline equivalent. With the head the order made no measurable difference.

## 4. `src/lib/identify.ts` and `src/server/ai/identify.ts`

1. Copy `scoring.ts`, `decision.ts`, `quality.ts`, `constants.ts` into `src/lib/identify-v2/` (pure, no imports
   outside the folder).
2. In `src/server/ai/identify.ts`, where today

   ```ts
   const ranked = rankCandidates(refs, IDENTIFY);
   const nearest = ranked.length ? [] : similarLooking(refs, IDENTIFY);
   ```

   use, when the switch is on:

   ```ts
   const d = decide({ matches: refs, catsFound: a.cats, quality: a.quality }, IDENTIFY_V2, QUALITY_LIMITS);
   const ranked  = d.outcome === "possible" || d.outcome === "suggested" ? d.candidates : [];   // same shape as Ranked
   const nearest = d.outcome === "no_clear_match" ? d.similarLooking : [];
   ```

   `Candidate` has the fields of `Ranked` (`catId`, `score`, `bestPhotoId`, `refs`, `band`), with `band: "closer"`
   only on a highlighted first candidate.
3. Status mapping: `cannot_assess` with reason `no_cat` → existing `no_cat`; any other `cannot_assess` reason → a new
   status (for example `cannot_assess`) with the advice strings; `no_clear_match` → existing `no_match`;
   `possible` / `suggested` → existing `candidates`. `multiple_cats` and `no_references` are decided before
   `decide()` exactly as today.
4. `score` is a cosine of head vectors. It is on a **different scale** from today's cosines (unknown cats' best
   scores have a median near 0.43 instead of 0.75), so `IDENTIFY.floor` and friends must never be applied to it, and
   it must never be shown as a percentage.
5. `REFERENCES_PER_CAT` stays 3. The thresholds in `IDENTIFY_V2` were set with that cap and with galleries of about
   85 cats; they stay safe in smaller galleries (see the report, "gallery size") and let more unknown cats through in
   larger ones, like the shipped thresholds do.
6. Never enrol a query photograph as a reference because the rule highlighted a candidate; enrolment stays a human
   decision (the head does not change that).

## 5. Rollback switch

One environment variable read by server and worker, default **off**: `IDENTIFY_V2=1`
(`IDENTIFY_V2_ENABLED_DEFAULT = false` in `constants.ts`).

- off: `embedImage` returns the plain vector under the old tag, the server calls `rankCandidates(refs, IDENTIFY)`.
  This is today's behaviour bit for bit; the old vectors were never deleted, so switching off needs no data change.
- on: head vectors, new tag, `decide()`.
- The switch must change the tag and the rule together. A server on v2 with a worker on v1 finds no comparable
  references and answers `no_references`; that is the safe failure.

## 6. Cost

Measured on a shared laptop that other builds kept busy (`docs/evidence/reid-v2/latency.json`; medians; absolute
times are inflated, ratios are meaningful):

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

F1 therefore adds well under a millisecond and no memory beyond a 230 KiB table to an Identify request; its
latency and memory are those of the shipped pipeline (the app's own p95 comes from `scripts/loadtest.ts`, which this
work did not re-run).

## 7. What is deliberately not here

- **F2** (ORB inliers as a third decision input) is frozen in `frozen-v2.json` and measured on the holdout, but has
  no TypeScript: it needs an OpenCV build in the worker (ORB, brute-force Hamming matching, RANSAC) and about
  26 KB of stored descriptors per reference. If it is pursued, the Node implementation must be checked against
  `eval/reid/v2/lib/local.py` on the development pool before its frozen thresholds mean anything.
- **A second photograph** (`fuseTwoPhotographs`) is provided as a function and measured in B6, but its thresholds
  were not frozen; it is not part of F1.
- **DINOv2-base** ranks better and costs about 3 times the encoder time and 4 times the file size; it was not
  frozen and has no holdout result.
