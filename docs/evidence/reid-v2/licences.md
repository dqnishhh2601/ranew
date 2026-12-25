# Licences checked in the second recognition round

Checked on 2026-12-25. Model licences were read from the upstream repository record on huggingface.co
(`https://huggingface.co/api/models/<repo>`, fields `cardData.license` and the `license:` tag). File sizes and
SHA-256 values are in `model-files.json`.

## Model weights

| Model | Files used (ONNX export) | Upstream | Licence | Role here | May ship with the app |
|---|---|---|---|---|---|
| DINOv2-small | `Xenova/dinov2-small` `onnx/model.onnx` (84.4 MiB), `onnx/model_quantized.onnx` (23.3 MiB) | `facebook/dinov2-small` | Apache-2.0 | shipped encoder; baseline and finalist | yes (already does) |
| DINOv2-base | `Xenova/dinov2-base` `onnx/model.onnx` (330.5 MiB), `onnx/model_quantized.onnx` (86.8 MiB) | `facebook/dinov2-base` | Apache-2.0 | B3 comparison | yes, licence-wise; not adopted (cost) |
| SigLIP-base patch16-224, vision tower | `Xenova/siglip-base-patch16-224` `onnx/vision_model.onnx` (354.6 MiB), `onnx/vision_model_quantized.onnx` (94.9 MiB) | `google/siglip-base-patch16-224` | Apache-2.0 | B3 comparison (a different training objective) | yes, licence-wise; not adopted (worse) |
| DINOv2-small with registers | `onnx-community/dinov2-with-registers-small` `onnx/model.onnx` (84.4 MiB) | `facebook/dinov2-with-registers-small` | Apache-2.0 | downloaded, not evaluated (time) | yes, licence-wise |
| YOLOS-tiny | `Xenova/yolos-tiny` | `hustvl/yolos-tiny` | Apache-2.0 | shipped cat detector, unchanged | yes (already does) |
| MegaDescriptor-T-224 | not downloaded | `BVRA/MegaDescriptor-T-224` | **CC BY-NC 4.0** | none | **no.** Non-commercial terms; the app is distributed without that restriction. Its repository holds only `pytorch_model.bin` (no ONNX), and running it would need PyTorch/timm, which this evaluation was not allowed to install. It was not run and must not be shipped. |
| DINOv3 | not downloaded | Meta | custom DINOv3 licence | none | not used: the licence is not a standard permissive one and was not reviewed for this use |
| CLIP ViT-B/32, MobileNetV4-conv-small | round-one files only | `openai/clip-vit-base-patch32`, `timm/mobilenetv4_conv_small.e2400_r224_in1k` | see `docs/evidence/reid/model-comparison.md` (round one) | first-half rows reused from the round-one cache; not re-run | not adopted |

The ONNX conversions by `Xenova` / `onnx-community` carry the upstream licence; no separate terms are stated in
those repositories' records.

## The head (`eval/reid/v2/integration/head-v2.json`)

A mean vector (384 numbers), 64 direction vectors and 64 gains: an aggregate statistic (the principal directions of
within-identity variation) of 816 photographs of the dataset below. It contains no photograph, thumbnail or
per-photograph vector. The dataset is CC BY 4.0, which allows derived works with attribution; the attribution is the
dataset entry below and must travel with the file if the head ships.

## Data

| Item | Licence | Use |
|---|---|---|
| Cat Individual Images (Kaggle `timost1234/cat-individuals`) | CC BY 4.0 as declared by its uploader (see `docs/evidence/reid/dataset-and-licence.md`; the declaration could not be verified beyond the dataset page) | development pool and the fresh holdout. Photographs were downloaded from the dataset's public storage only, stay under `.data/` (git-ignored) and are not in `docs/` or `eval/`. Evidence names photographs by dataset-relative file name only. |

No photograph was uploaded to any service. No account, API key or paid service was used.

## Software used for the offline evaluation only (nothing here ships)

| Package | Version | Licence | Use |
|---|---|---|---|
| numpy | 2.5.2 | BSD-3-Clause | all Python arithmetic, including the logistic fits |
| opencv-python-headless | 5.1.0.95 (user site) and 4.12.0.88 (unpacked under `.data/reid/pydeps/cv4`, `--no-deps`) | Apache-2.0 (OpenCV 4.5 and later) | ORB + RANSAC (B4) and the cat-face cascade (B1). Version 5 no longer contains `CascadeClassifier` or the cascade files, so 4.12 was unpacked beside it from PyPI. |
| `haarcascade_frontalcatface_extended.xml` | bundled with OpenCV 4.12 | distributed with OpenCV under its licence; contributed by Joseph Howse; the file header carries the Intel/OpenCV BSD-style licence text | face/head crop for B1 and for "view-aware" scoring in B2. Not adopted, so nothing to ship. |
| scikit-learn (+ scipy, joblib, threadpoolctl) | 1.10.0 | BSD-3-Clause | installed as the task allowed, used for a first check of the logistic fit and then replaced by a numpy fit (`lib/decision.py`); no result depends on it |

If the experimental system F2 (ORB evidence) were ever shipped, the worker would need an OpenCV build for Node
(for example the WebAssembly build of OpenCV, Apache-2.0). That dependency was **not** installed or tested here.
