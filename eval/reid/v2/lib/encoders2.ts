// Encoders of the second round. The first round compared DINOv2-small, CLIP ViT-B/32 and MobileNetV4-small; this round
// adds a larger DINOv2, DINOv2 with registers (same size, different training recipe) and SigLIP (different objective).
// Weight licences were read from the upstream model cards on huggingface.co on 2026-12-25 (docs/evidence/reid-v2/licences.md).
import type { EncoderSpec } from "../../lib/encoders";

export interface EncoderSpec2 extends Omit<EncoderSpec, "family"> { family: "dinov2" | "siglip-vision"; registers?: number; dims: number }
const DINO_PRE = "resize shortest edge 256 (bicubic) → centre crop 224 → scale 1/255 → ImageNet mean/std";
const X = ["config.json", "preprocessor_config.json"];
export const ENCODERS2: EncoderSpec2[] = [
  { key: "dinov2-small.fp32", repo: "Xenova/dinov2-small", dtype: "fp32", family: "dinov2", file: "onnx/model.onnx", extra: X, dims: 384, upstream: "facebook/dinov2-small", licence: "Apache-2.0", licenceSource: "https://huggingface.co/facebook/dinov2-small", featureLayer: "last_hidden_state: CLS token", preprocessing: DINO_PRE, outputs: ["cls", "mean"] },
  { key: "dinov2-small.q8", repo: "Xenova/dinov2-small", dtype: "q8", family: "dinov2", file: "onnx/model_quantized.onnx", extra: X, dims: 384, upstream: "facebook/dinov2-small", licence: "Apache-2.0", licenceSource: "https://huggingface.co/facebook/dinov2-small", featureLayer: "last_hidden_state: CLS token", preprocessing: DINO_PRE, outputs: ["cls", "mean"] },
  { key: "dinov2-base.fp32", repo: "Xenova/dinov2-base", dtype: "fp32", family: "dinov2", file: "onnx/model.onnx", extra: X, dims: 768, upstream: "facebook/dinov2-base", licence: "Apache-2.0", licenceSource: "https://huggingface.co/facebook/dinov2-base", featureLayer: "last_hidden_state: CLS token", preprocessing: DINO_PRE, outputs: ["cls", "mean"] },
  { key: "dinov2-base.q8", repo: "Xenova/dinov2-base", dtype: "q8", family: "dinov2", file: "onnx/model_quantized.onnx", extra: X, dims: 768, upstream: "facebook/dinov2-base", licence: "Apache-2.0", licenceSource: "https://huggingface.co/facebook/dinov2-base", featureLayer: "last_hidden_state: CLS token", preprocessing: DINO_PRE, outputs: ["cls", "mean"] },
  { key: "dinov2-reg-small.fp32", repo: "onnx-community/dinov2-with-registers-small", dtype: "fp32", family: "dinov2", registers: 4, file: "onnx/model.onnx", extra: X, dims: 384, upstream: "facebook/dinov2-with-registers-small", licence: "Apache-2.0", licenceSource: "https://huggingface.co/facebook/dinov2-with-registers-small", featureLayer: "last_hidden_state: CLS token (4 register tokens skipped for the patch mean)", preprocessing: DINO_PRE, outputs: ["cls", "mean"] },
  { key: "siglip-base.fp32", repo: "Xenova/siglip-base-patch16-224", dtype: "fp32", family: "siglip-vision", file: "onnx/vision_model.onnx", extra: X, dims: 768, upstream: "google/siglip-base-patch16-224", licence: "Apache-2.0", licenceSource: "https://huggingface.co/google/siglip-base-patch16-224", featureLayer: "pooler_output of the vision tower (attention-pooled, 768-d)", preprocessing: "resize to 224×224 (bicubic, aspect not kept) → scale 1/255 → mean/std 0.5", outputs: ["embed"] },
  { key: "siglip-base.q8", repo: "Xenova/siglip-base-patch16-224", dtype: "q8", family: "siglip-vision", file: "onnx/vision_model_quantized.onnx", extra: X, dims: 768, upstream: "google/siglip-base-patch16-224", licence: "Apache-2.0", licenceSource: "https://huggingface.co/google/siglip-base-patch16-224", featureLayer: "pooler_output of the vision tower (attention-pooled, 768-d)", preprocessing: "resize to 224×224 (bicubic, aspect not kept) → scale 1/255 → mean/std 0.5", outputs: ["embed"] },
];
export const encoder2 = (key: string): EncoderSpec2 => {
  const e = ENCODERS2.find((x) => x.key === key);
  if (!e) throw new Error(`unknown encoder "${key}". Known: ${ENCODERS2.map((x) => x.key).join(", ")}`);
  return e;
};
