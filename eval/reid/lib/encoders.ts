// The encoders compared in the evaluation. Weights are kept in .data/reid/models (git-ignored), separate from
// the app's .models folder, so that candidates which lose the comparison are never shipped with the app.
import path from "node:path";
import { DATA } from "./common";

export const EVAL_MODEL_DIR = path.join(DATA, "models");

export interface EncoderSpec {
  key: string;
  repo: string;
  /** transformers.js dtype: fp32 = float weights, q8 = 8-bit dynamically quantised weights. */
  dtype: "fp32" | "q8";
  family: "dinov2" | "clip-vision" | "timm-classifier";
  /** ONNX file inside the repository. */
  file: string;
  /** Other repository files the loader needs. */
  extra: string[];
  upstream: string;
  licence: string;
  licenceSource: string;
  featureLayer: string;
  preprocessing: string;
  /** Named feature vectors this encoder yields per image. */
  outputs: string[];
}

const DINO_PRE = "resize shortest edge 256 (bicubic) → centre crop 224 → scale 1/255 → ImageNet mean/std";
export const ENCODERS: EncoderSpec[] = [
  {
    key: "dinov2-small.fp32", repo: "Xenova/dinov2-small", dtype: "fp32", family: "dinov2", file: "onnx/model.onnx", extra: ["config.json", "preprocessor_config.json"],
    upstream: "facebook/dinov2-small", licence: "Apache-2.0", licenceSource: "https://huggingface.co/facebook/dinov2-small (licence tag) ",
    featureLayer: "last_hidden_state: CLS token (384-d) and mean of the 256 patch tokens (384-d)", preprocessing: DINO_PRE, outputs: ["cls", "mean"],
  },
  {
    key: "dinov2-small.q8", repo: "Xenova/dinov2-small", dtype: "q8", family: "dinov2", file: "onnx/model_quantized.onnx", extra: ["config.json", "preprocessor_config.json"],
    upstream: "facebook/dinov2-small", licence: "Apache-2.0", licenceSource: "https://huggingface.co/facebook/dinov2-small (licence tag)",
    featureLayer: "last_hidden_state: CLS token (384-d) and mean of the 256 patch tokens (384-d)", preprocessing: DINO_PRE, outputs: ["cls", "mean"],
  },
  {
    key: "clip-vit-b32.fp32", repo: "Xenova/clip-vit-base-patch32", dtype: "fp32", family: "clip-vision", file: "onnx/vision_model.onnx", extra: ["config.json", "preprocessor_config.json"],
    upstream: "openai/clip-vit-base-patch32", licence: "MIT", licenceSource: "https://github.com/openai/CLIP/blob/main/LICENSE and the licence tag of https://huggingface.co/Xenova/clip-vit-base-patch32",
    featureLayer: "image_embeds: projected pooled output of the vision tower (512-d)", preprocessing: "resize shortest edge 224 (bicubic) → centre crop 224 → scale 1/255 → CLIP mean/std", outputs: ["embed"],
  },
  {
    key: "clip-vit-b32.q8", repo: "Xenova/clip-vit-base-patch32", dtype: "q8", family: "clip-vision", file: "onnx/vision_model_quantized.onnx", extra: ["config.json", "preprocessor_config.json"],
    upstream: "openai/clip-vit-base-patch32", licence: "MIT", licenceSource: "https://github.com/openai/CLIP/blob/main/LICENSE and the licence tag of https://huggingface.co/Xenova/clip-vit-base-patch32",
    featureLayer: "image_embeds: projected pooled output of the vision tower (512-d)", preprocessing: "resize shortest edge 224 (bicubic) → centre crop 224 → scale 1/255 → CLIP mean/std", outputs: ["embed"],
  },
  {
    key: "mobilenetv4-conv-small.fp32", repo: "onnx-community/mobilenetv4_conv_small.e2400_r224_in1k", dtype: "fp32", family: "timm-classifier", file: "onnx/model.onnx", extra: ["config.json", "preprocessor_config.json"],
    upstream: "timm/mobilenetv4_conv_small.e2400_r224_in1k", licence: "Apache-2.0", licenceSource: "https://huggingface.co/timm/mobilenetv4_conv_small.e2400_r224_in1k (licence tag)",
    featureLayer: "logits (1000-d ImageNet-1k class scores, per-image mean removed) — the published ONNX export exposes no pooled feature output", preprocessing: "as published in the repository's preprocessor_config.json", outputs: ["logits"],
  },
  {
    key: "mobilenetv4-conv-small.q8", repo: "onnx-community/mobilenetv4_conv_small.e2400_r224_in1k", dtype: "q8", family: "timm-classifier", file: "onnx/model_quantized.onnx", extra: ["config.json", "preprocessor_config.json"],
    upstream: "timm/mobilenetv4_conv_small.e2400_r224_in1k", licence: "Apache-2.0", licenceSource: "https://huggingface.co/timm/mobilenetv4_conv_small.e2400_r224_in1k (licence tag)",
    featureLayer: "logits (1000-d ImageNet-1k class scores, per-image mean removed) — the published ONNX export exposes no pooled feature output", preprocessing: "as published in the repository's preprocessor_config.json", outputs: ["logits"],
  },
];

export const DETECTOR = { repo: "Xenova/yolos-tiny", file: "onnx/model.onnx", extra: ["config.json", "preprocessor_config.json"], upstream: "hustvl/yolos-tiny", licence: "Apache-2.0" } as const;
export const encoder = (key: string): EncoderSpec => {
  const e = ENCODERS.find((x) => x.key === key);
  if (!e) throw new Error(`unknown encoder "${key}". Known: ${ENCODERS.map((x) => x.key).join(", ")}`);
  return e;
};
