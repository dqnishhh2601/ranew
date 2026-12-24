# Dataset and licence record

Checked on 2026-12-23 and 2026-12-24. Everything here was read from public pages or public API responses, without an account, cookie, API key or payment.

## Dataset used: Cat Individual Images

| | |
|---|---|
| Name | Cat Individual Images ("Image dataset for cat face recognition") |
| Where | https://www.kaggle.com/datasets/timost1234/cat-individuals |
| Published by | Kaggle user KUAN-TING (`timost1234`), version 1, last updated 2020-06-08 |
| Photographs collected by | Tzu-Yuan Lin (stated in the dataset's acknowledgements) |
| Licence | **Attribution 4.0 International (CC BY 4.0)**, as declared by the uploader in the dataset's licence field |
| Licence text | https://creativecommons.org/licenses/by/4.0/ |
| Stated content | 13,536 photographs of 518 cats, taken with ordinary cameras and phones. Most at public animal shelters (Taipei City Animal Protection Office; New Taipei City Government Animal Protection and Health Inspection Office) and private shelters in Taipei; "the remaining images were collected from social media" |
| Labels | One folder per individual cat (`0001` … `0518`); the folder name is the identity |
| Attribution used here | Cat Individual Images, photographs collected by Tzu-Yuan Lin, published on Kaggle by KUAN-TING (timost1234), 2020, CC BY 4.0 |

### How the licence was verified

- The public metadata endpoint `https://www.kaggle.com/api/v1/datasets/view/timost1234/cat-individuals` answers without credentials and returns `"licenseName": "Attribution 4.0 International (CC BY 4.0)"`, `"isPrivate": false`, `"totalBytes": 11247919277`.
- The dataset page shows the same licence and the description quoted above.
- The same dataset is catalogued as `CatIndividualImages` by the WildlifeDatasets project (`wildlife_datasets/datasets/cat_individual_images.py` in github.com/WildlifeDatasets/wildlife-datasets), whose summary records the licence as "Attribution 4.0 International (CC BY 4.0)" for the same Kaggle reference. That project obtains it through the Kaggle client ("Kaggle required"); this evaluation used the anonymous download endpoint instead.

CC BY 4.0 permits copying, redistribution and adaptation for any purpose, including evaluation, with attribution.

### Caveats about that licence (recorded, not resolved)

- The licence is the **uploader's declaration**. The description says part of the photographs "were collected from social media". Whether the uploader held the rights to license those photographs cannot be verified from here.
- For that reason this repository contains **no photograph, no thumbnail and no per-photograph vector** from the dataset, even though CC BY 4.0 on its face would allow redistribution. Evidence files name photographs only by their dataset-relative file name (for example `0311/0311_005.jpg`). The photographs and their vectors live in `.data/reid/` (git-ignored) on the machine that runs the evaluation.
- One aggregate statistic is stored: `eval/reid/transforms/dinov2-small.fp32.crop.cls.centre.json`, the mean of the encoder's 384-number feature vector over 648 development reference photographs. No photograph can be recovered from it. It is derived from the dataset and is covered by the attribution above; if it is copied into the app, that attribution goes with it.
- The dataset is used for evaluation only. No model was trained or fine-tuned on it.

### How it was obtained

- `https://www.kaggle.com/api/v1/datasets/download/timost1234/cat-individuals` answers an anonymous request with HTTP 302 to a short-lived signed storage URL. No account, cookie or key is sent.
- The archive is one 10.45 GiB ZIP64 file. The storage URL honours HTTP range requests, so the evaluation reads the archive's central directory (file names, sizes, CRC-32) and then fetches only the sampled photographs: 2,889 files, 1.8 GB, under the 2 GB cap. Each file's CRC-32 is checked against the archive's own record and its sha256 is stored.
- Commands: `eval/reid/01-listing.ts` and `eval/reid/02-ingest.ts` (see `eval/reid/README.md`).

### What the archive actually contains

- 13,879 entries; 509 identity folders with photographs (not 518).
- **Identity-label conflicts.** 17 groups of identity folders (35 folders) share byte-identical photographs with another folder. They are excluded from every role. Details: `duplicate-audit.md`.
- **No capture metadata.** None of the 2,889 downloaded photographs carries EXIF; file names are sequential numbers; every archive entry has the same timestamp. Capture sessions had to be annotated by eye (`eval/reid/sessions.manual.json`).
- Photographs per identity folder: minimum 6, median 20, maximum 347.
- Identity folders below about `0286` are mostly shelter cats photographed in one visit to one cage. Folders from about `0286` upward are mostly pet cats photographed by their owners in several settings.

## Candidates rejected, and why

| Candidate | Where | Reason not used |
|---|---|---|
| PetFace (cat subset) | PetFace project page | Access is granted through a Google Form request under research-only terms, so it cannot be obtained without identifying a requester, and no dataset licence is stated. Not obtainable under this task's rules. |
| WildlifeReID-10k | Hugging Face / Kaggle, WildlifeDatasets | Licence tag "other" (a mix of the licences of its sources). Its cat photographs are this same Cat Individual Images dataset, so it adds nothing and is far larger. |
| `cronenberg64/cat-re-identification-image-dataset` | Kaggle | Labelled MIT, but the photographs are scraped from adoption listings on neko-jirushi.com. The uploader's right to license them is doubtful, so the licence cannot be called clear. |
| LCW — Labelled Cats in the Wild (`dseidli/…`) | Kaggle | Labelled Apache-2.0, but the photographs are scraped from Petfinder listings (same doubt), and the archive is about 22 GB. |
| `alessandro54/labeled-cats-in-the-wild-refined` | Hugging Face | Derivative of LCW; inherits its provenance problem. |
| `tobiastrein/heellostreetcat-individuals` | Kaggle | CC BY-NC 4.0 (non-commercial), and the images are frames from one feeder livestream: a single viewpoint, about 1.5 GB. |
| Zenodo search ("cat re-identification", "individual cat") | zenodo.org | Nothing relevant with individual labels was found. |

No source that needs a login or an API key was used. The one that needs an identity (PetFace's request form) is recorded above and was skipped.

## Pretrained models

Licences of the encoders and of the detector are recorded in `model-comparison.md` and `model-comparison.json`. `BVRA/MegaDescriptor-T-224` was rejected on two grounds: CC BY-NC 4.0, and it was trained on a collection that includes this dataset.
