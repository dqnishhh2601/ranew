# Recommendation for the app

For the engineer who owns `worker/models.ts`, `src/lib/identify.ts` and `api.match_refs`. Every number is from `report.md` (final partition, one run, frozen configuration) unless it says "development". Counts are given so that the percentages can be checked.

## Verdict

**Experimental.** Individual-cat recognition did not meet the quality gates on unseen cats. Do not describe it as validated, accurate or reliable. Keep manual search as the main way to find a cat and present Identify as an opt-in preview.

| Gate | Required | Frozen primary (mean-centred feature) | Frozen secondary (the app's feature as it is) |
|---|---|---|---|
| Known top-3 after abstention | at least 80% | MISSED, 20.5% (15 / 73) | MISSED, 23.3% (17 / 73) |
| Unknown false-suggestion rate | at most 10% | MISSED, 10.8% (10 / 93) | MISSED, 10.8% (10 / 93) |
| Accepted top-1 precision | at least 90% | MISSED, 84.6% (11 / 13) | PASSED, 100% (6 / 6) |
| Known coverage | at least 60% | MISSED, 17.8% (13 / 73) | MISSED, 8.2% (6 / 73) |

Gallery: 84 cats. Random top-3 would be 3.6%. With no threshold at all, the true cat is in the first three for 89.0% of known queries (65 / 73) and first for 69.9% (51 / 73, the app's feature). So the model ranks well. What it cannot do is tell "a cat we know" from "a cat we have never seen": the two score ranges overlap.

## What to change

### 1. Model: keep it

| Setting | Value | Change? |
|---|---|---|
| Model id | `Xenova/dinov2-small` | no |
| dtype | `fp32` | no |
| Feature | CLS token of `last_hidden_state`, L2-normalised (`embedImage(jpeg, "cls")`) | no |
| Crop | on (YOLOS-tiny cat box, margin 0.08, as in `worker/models.ts`) | no |
| Version tag | `dinov2-small.fp32.cls.catcrop-v3` | no; stored vectors stay valid |

Reasons:

- No other encoder that was tried came close on development data. Raw top-1: DINOv2-small CLS 73.3%, CLIP ViT-B/32 45.3%, MobileNetV4-small 45.3%, colour histogram 13.3%.
- Mean pooling and CLS+mean are worse than CLS alone (development raw top-1 38.7% and 66.7% against 73.3%). Do not use them.
- **Do not add the mean-centring step.** It was selected on development data (cross-validated 28.0% against 17.3%) and frozen as the primary configuration. On the final partition it was not better than the plain feature (20.5% against 23.3%). It would need a migration of every stored vector and buys nothing that was measured.
- Cropping is about neutral on this dataset (development raw top-1 73.3% cropped, 77.3% whole frame, 75 queries). These are close-range pet photographs. Keep the crop: it is what the app ships, and street photographs have far more background.

Optional, for memory only: the `q8` export of the same model (23.3 MiB instead of 84.4 MiB) matched `fp32` on development data (raw top-1 73.3% both). It was **not** run on the final partition and its vectors are not identical to `fp32` vectors, so switching means a new version tag and re-embedding every reference. Only do this if memory on the server forces it.

### 2. Thresholds in `src/lib/identify.ts`

```ts
export const IDENTIFY: IdentifyConfig = { floor: 0.815, strong: 0.85, margin: 0.05, maxCandidates: 3 };
```

These go with a cap of 3 reference photographs per cat (next section). They were frozen before the final partition was touched.

What they did on the final partition:

- A photograph of a cat **not** in the gallery was shown a suggestion 10 times in 93 (10.8%, interval 5.4% to 17.2%).
- A photograph of an enrolled cat was shown the true cat 17 times in 73 (23.3%, interval 12.0% to 35.4%). It was shown nothing 54 times and only wrong cats twice.
- 9 photographs reached the "closer" band. 6 were right. 3 were cats that are not in the gallery at all.

What the current values (0.62 / 0.72 / 0.05, no cap) did on the same photographs:

- A cat not in the gallery was shown a suggestion **86 times in 93 (92.5%)**, and 18 of the 93 were shown in the "closer" band.
- An enrolled cat was shown the true cat 62 times in 73 (84.9%).

So today the app tells almost everyone who photographs a new cat that it is a cat the neighbourhood already knows. That is the main thing to fix. The price of the fix is that three in four photographs of known cats get no labelled match.

### 3. Wording and layout

- Call a result at or above the floor **"Possible match"**. Do not use "Closer match" or anything stronger: one in three results in that band was a cat that is not in the gallery (3 of 9).
- When nothing reaches the floor, say **"No clear match"**.
- Recommended, because the ranking is good even though the score is not: under "No clear match", list the three nearest cats under a heading such as **"Similar-looking cats, not a match"**, with "None of these, add as a new cat" given equal weight. For an enrolled cat the true cat is in that list about 89% of the time (65 / 73). For a new cat the list is always three wrong cats, which is why it must not be called a match. This needs `rankCandidates` to return the below-floor cats in a separate list; it is a product decision and was not built here.
- Label the screen as an experimental preview and keep manual search first.

### 4. Cap the references per cat in `api.match_refs`

`api.match_refs` (`db/migrations/0003_api.sql`) compares against every reference a cat has. The score is the best match over a cat's references, so a cat with more photographs wins more often by chance. Tested directly on development data: with half the cats holding one reference and half holding up to eight, the well-photographed half took 76.4% of all wrong first ranks, and a cat with one reference was ranked first 45.4% of the time against 79.8% for a cat with many. With equal counts the split was 53.3%.

Admit at most **3** references per cat. A sketch for a new migration (not run against the database here):

```sql
select r.cat_id, r.photo_id, r.similarity
from (
  select p.cat_id, p.id as photo_id, app.dot(e.embedding, p_query) as similarity,
         row_number() over (partition by p.cat_id order by p.created_at, p.id) as k
  from public.photo_embeddings e
  join public.photos p on p.id = e.photo_id
  join public.cats c on c.id = p.cat_id
  where e.neighbourhood_id = n and e.state = 'ready'
    and e.model_version = p_model and e.dims = array_length(p_query, 1)
    and p.is_reference and p.visibility = 'neighbourhood'
    and c.state = 'active' and c.neighbourhood_id = n
) r
where r.k <= 3;
```

The evaluation chose a cat's references in turn from different capture sessions. The app has no session field; oldest-first is an approximation. Preferring photographs taken on different days would be closer to what was measured. That variant was not tested.

A cap does not help a cat that has only one reference. Encourage two or three confirmed photographs per cat, taken on different days.

## Expected time and memory

Unchanged, because the model is unchanged. Measured on an x64 laptop CPU (12 logical cores) with no GPU, while other heavy programs were running, so the times are pessimistic.

| | fp32 (current) | q8 (optional) |
|---|---|---|
| Model file | 84.4 MiB | 23.3 MiB |
| Encoder only, warm median | about 1.2 s | about 1.0 s |
| Whole request (sanitise, detect, crop, embed), warm median / p90 | about 4.3 s / 5.4 s | about 4.1 s / 5.9 s |
| First request after process start | about 16 s | about 13 s |
| Peak RSS, detector and encoder in one process | 584 MB | 487 MB |

The detector (YOLOS-tiny, 25.0 MiB) and the image clean-up account for about half of the request time: the same path with a trivial encoder took about 2.3 s. Peak RSS does not include the web server or the database.

## Not verified

- **ARM64.** Nothing was run on linux-arm64. The installed `onnxruntime-node` 1.30.0 package contains a `linux/arm64` binary and `sharp` lists linux-arm64 packages; that is package metadata, not a test. Time and memory on an Oracle Ampere instance are unmeasured.
- **Yishun.** No community cat from Yishun was in the test. The cats are Taipei shelter and pet cats. See `limitations.md`. The thresholds are a starting point and should be re-checked on the neighbourhood's own photographs.
- **Gallery size.** The thresholds were set with about 85 cats in the gallery. With fewer cats a new cat has fewer chances to pass the floor, so the false-suggestion rate should be lower; that was not measured.
- **The app's own tests and demo.** Tests or seeded demo examples that expect a match at the old floor of 0.62 may need new expectations. They were not run as part of this work.
- **The SQL sketch** above was not executed.

## What would be needed for a "validated" label

A general-purpose image encoder scores "same coat in the same kind of place" about as high as "same cat on another day" (see the error examples in `limitations.md`). Thresholds cannot fix that. The options, none of them tried here: an encoder trained for individual re-identification under a licence that allows this use (the one public candidate found, MegaDescriptor, is CC BY-NC and was trained on this dataset); fine-tuning on labelled cats with separate held-out cats; or asking for two or three photographs per query and combining them. Whichever is chosen should be measured with `eval/reid/` on a new final set, because this one has now been used.
