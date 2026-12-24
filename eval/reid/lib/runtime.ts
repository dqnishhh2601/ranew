// Model runtime for the evaluation. It reuses the app's own code paths wherever they exist:
//   • src/server/images.ts  sanitiseImage  — what every upload goes through (max edge 1280 for Identify)
//   • worker/models.ts      detectObjects, suppress, cropTo, embedImage — the detector, the crop and the encoder
// Weights are read from .data/reid/models (see 00-models.ts); nothing is downloaded at run time.
import sharp from "sharp";
import { EVAL_MODEL_DIR, type EncoderSpec } from "./encoders";
import { unit } from "./common";

process.env.RANEW_MODEL_DIR = EVAL_MODEL_DIR;
process.env.RANEW_MODELS_DOWNLOAD = "0";
delete process.env.EMBED_MODEL;
delete process.env.DETECT_MODEL;

export const worker = await import("../../../worker/models");
const hf = await import("@huggingface/transformers");
const { sanitiseImage } = await import("../../../src/server/images");

/** Same as DETECT_EDGE in worker/models.ts (not exported there). `parity` in 05-prepare.ts checks the two paths agree. */
const DETECT_EDGE = 512;

export interface Prepared {
  full: Buffer;
  /** Crop of the most confident cat box, or null when the detector found no cat (the app then embeds the whole frame). */
  crop: Buffer | null;
  cats: number;
  people: number;
  width: number;
  height: number;
  msSanitise: number;
  msDetect: number;
}

/** sanitise → detect → crop, step for step what analyseImage() in worker/models.ts does before it embeds. */
export async function prepare(raw: Buffer): Promise<Prepared> {
  const t0 = performance.now();
  const img = await sanitiseImage(raw, { maxEdge: 1280 });
  const t1 = performance.now();
  const jpeg = img.full;
  const W = img.width, H = img.height;
  const k = Math.min(1, DETECT_EDGE / Math.max(W, H));
  const small = k < 1 ? await sharp(jpeg).resize(Math.round(W * k), Math.round(H * k)).jpeg({ quality: 88 }).toBuffer() : jpeg;
  const dets = (await worker.detectObjects(small, 0.5)).map((d) => ({ ...d, box: { xmin: d.box.xmin / k, ymin: d.box.ymin / k, xmax: d.box.xmax / k, ymax: d.box.ymax / k } }));
  const cats = worker.suppress(dets.filter((d) => d.label === "cat" && d.score >= 0.6));
  const people = worker.suppress(dets.filter((d) => d.label === "person" && d.score >= 0.7)).length;
  const crop = cats[0] ? await worker.cropTo(jpeg, cats[0].box) : null;
  return { full: jpeg, crop, cats: cats.length, people, width: W, height: H, msSanitise: t1 - t0, msDetect: performance.now() - t1 };
}

async function toRaw(jpeg: Buffer) {
  const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return new hf.RawImage(new Uint8ClampedArray(data), info.width, info.height, 3);
}

export interface LoadedEncoder { spec: EncoderSpec; embed(jpeg: Buffer): Promise<Record<string, number[]>>; dispose(): Promise<void> }

type Tensorish = { dims: number[]; data: Float32Array };

export async function loadEncoder(spec: EncoderSpec): Promise<LoadedEncoder> {
  const processor = await hf.AutoImageProcessor.from_pretrained(spec.repo);
  const opts = { dtype: spec.dtype } as const;
  const model =
    spec.family === "clip-vision" ? await hf.CLIPVisionModelWithProjection.from_pretrained(spec.repo, opts)
    : spec.family === "timm-classifier" ? await hf.AutoModelForImageClassification.from_pretrained(spec.repo, opts)
    : await hf.AutoModel.from_pretrained(spec.repo, opts);
  return {
    spec,
    async embed(jpeg): Promise<Record<string, number[]>> {
      const out = (await model(await processor(await toRaw(jpeg)))) as Record<string, Tensorish>;
      if (spec.family === "dinov2") {
        const h = out.last_hidden_state;
        const [, tokens, dim] = h.dims;
        const mean = new Float32Array(dim);
        for (let t = 1; t < tokens; t++) for (let d = 0; d < dim; d++) mean[d] += h.data[t * dim + d] / (tokens - 1);
        return { cls: unit(h.data.subarray(0, dim)), mean: unit(mean) };
      }
      if (spec.family === "clip-vision") return { embed: unit(out.image_embeds.data) };
      // Raw class logits share a large common offset (cosine between any two photographs is about 0.999), so the
      // per-image mean is removed before normalising. Decided on three development reference photographs in the
      // smoke test (tools/smoke.ts), before any query was scored.
      const lg = out.logits.data;
      let mean = 0;
      for (let i = 0; i < lg.length; i++) mean += lg[i] / lg.length;
      return { logits: unit(Array.from(lg, (x) => x - mean)) };
    },
    async dispose() { await (model as unknown as { dispose(): Promise<unknown> }).dispose(); },
  };
}

/** Colour-only baseline: 8×8×8 RGB histogram of a 96×96 copy, square-rooted, unit length (as in eval/identify.ts). */
export async function colourHistogram(jpeg: Buffer): Promise<number[]> {
  const data = await sharp(jpeg).resize(96, 96, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const h = new Array<number>(512).fill(0);
  for (let i = 0; i < data.length; i += 3) h[(data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5)]++;
  return unit(h.map(Math.sqrt));
}
