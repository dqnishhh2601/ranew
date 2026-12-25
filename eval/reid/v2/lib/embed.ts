// Encoder loader for the second round: the same processor and pixel path as worker/models.ts (sharp → RGB RawImage →
// the repository's own image processor → ONNX Runtime), plus access to the patch tokens.
import sharp from "sharp";
import { unit } from "../../lib/common";
import "../../lib/runtime"; // sets the model directory exactly as the first round did, and forbids downloads at run time
import type { EncoderSpec2 } from "./encoders2";

const hf = await import("@huggingface/transformers");
type Tensorish = { dims: number[]; data: Float32Array };

async function toRaw(jpeg: Buffer) {
  const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return new hf.RawImage(new Uint8ClampedArray(data), info.width, info.height, 3);
}
export interface Embedded { vectors: Record<string, number[]>; /** L2-normalised patch tokens, row-major [tokens × dim]; DINOv2 family only */ tokens?: Float32Array; grid?: number; dim?: number }
export interface Loaded2 { spec: EncoderSpec2; embed(jpeg: Buffer, wantTokens?: boolean): Promise<Embedded>; dispose(): Promise<void> }

export async function loadEncoder2(spec: EncoderSpec2): Promise<Loaded2> {
  const processor = await hf.AutoImageProcessor.from_pretrained(spec.repo);
  const opts = { dtype: spec.dtype } as const;
  const model = spec.family === "siglip-vision" ? await hf.SiglipVisionModel.from_pretrained(spec.repo, opts) : await hf.AutoModel.from_pretrained(spec.repo, opts);
  return {
    spec,
    async embed(jpeg, wantTokens = false) {
      const out = (await model(await processor(await toRaw(jpeg)))) as Record<string, Tensorish>;
      if (spec.family === "siglip-vision") return { vectors: { embed: unit(out.pooler_output.data) } };
      const h = out.last_hidden_state;
      const [, tokens, dim] = h.dims;
      const first = 1 + (spec.registers ?? 0);
      const n = tokens - first;
      const mean = new Float32Array(dim);
      for (let t = first; t < tokens; t++) for (let d = 0; d < dim; d++) mean[d] += h.data[t * dim + d] / n;
      const res: Embedded = { vectors: { cls: unit(h.data.subarray(0, dim)), mean: unit(mean) } };
      if (wantTokens) {
        const tk = new Float32Array(n * dim);
        for (let t = 0; t < n; t++) {
          let s = 0;
          for (let d = 0; d < dim; d++) { const v = h.data[(t + first) * dim + d]; s += v * v; }
          const k = 1 / (Math.sqrt(s) || 1);
          for (let d = 0; d < dim; d++) tk[t * dim + d] = h.data[(t + first) * dim + d] * k;
        }
        res.tokens = tk; res.grid = Math.round(Math.sqrt(n)); res.dim = dim;
      }
      return res;
    },
    async dispose() { await (model as unknown as { dispose(): Promise<unknown> }).dispose(); },
  };
}
