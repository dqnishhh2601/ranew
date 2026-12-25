// Local models for Ranew, run with ONNX Runtime through transformers.js. No data leaves this machine.
// Used by the inference worker (worker/server.ts), the seed script and the evaluation scripts.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AutoModel, AutoProcessor, InterruptableStoppingCriteria, RawImage, env, pipeline,
  type AutomaticSpeechRecognitionPipeline, type ObjectDetectionPipeline, type PreTrainedModel, type Processor, type TextGenerationPipeline,
} from "@huggingface/transformers";
import sharp from "sharp";

export const MODEL_DIR = path.resolve(process.env.RANEW_MODEL_DIR ?? path.join(import.meta.dirname, "..", ".models"));
mkdirSync(MODEL_DIR, { recursive: true });
env.cacheDir = shortPath(MODEL_DIR);

/** ONNX Runtime on Windows cannot open files beyond MAX_PATH; reach a deep model folder through a short junction. */
function shortPath(target: string): string {
  if (process.platform !== "win32" || target.length < 110) return target;
  const link = path.join(os.tmpdir(), `ranew-models-${createHash("sha1").update(target).digest("hex").slice(0, 10)}`);
  if (!existsSync(link)) symlinkSync(target, link, "junction");
  return link;
}
// Runtime never downloads. `npm run models:pull` sets this flag to fetch the weights once.
env.allowRemoteModels = process.env.RANEW_MODELS_DOWNLOAD === "1";

const DEFAULT_EMBED = "Xenova/dinov2-small";
/** Tag for stored vectors. The default model keeps the tag its stored vectors already carry. */
export function embedVersion(model: string | undefined): string {
  if (!model || model === DEFAULT_EMBED) return "dinov2-small.fp32.cls.catcrop-v3";
  return `${model.split("/").pop()!.toLowerCase().replace(/[^a-z0-9.-]+/g, "-")}.fp32.cls.catcrop-v3`;
}

export const MODELS = {
  // The version tag says which vectors are comparable. A different EMBED_MODEL gets a different tag, so its vectors
  // can never be compared with ones stored under the default model (found by the second recognition audit).
  embed: { id: process.env.EMBED_MODEL ?? "Xenova/dinov2-small", dtype: "fp32", version: embedVersion(process.env.EMBED_MODEL), licence: "Apache-2.0 (facebook/dinov2-small)" },
  detect: { id: process.env.DETECT_MODEL ?? "Xenova/yolos-tiny", dtype: "fp32", version: "yolos-tiny.fp32", licence: "Apache-2.0 (hustvl/yolos-tiny)" },
  asr: { id: process.env.ASR_MODEL ?? "onnx-community/whisper-base.en", dtype: "q8", version: "whisper-base.en.q8", licence: "Apache-2.0 (openai/whisper-base.en)" },
  llm: { id: process.env.LLM_MODEL ?? "onnx-community/Qwen2.5-0.5B-Instruct", dtype: process.env.LLM_DTYPE ?? "q4", version: `${(process.env.LLM_MODEL ?? "Qwen2.5-0.5B-Instruct").split("/").pop()}.${process.env.LLM_DTYPE ?? "q4"}`, licence: "Apache-2.0 (Qwen/Qwen2.5-0.5B-Instruct)" },
} as const;

type Loaded = {
  embed?: Promise<{ model: PreTrainedModel; processor: Processor }>;
  detect?: Promise<ObjectDetectionPipeline>;
  asr?: Promise<AutomaticSpeechRecognitionPipeline>;
  llm?: Promise<TextGenerationPipeline>;
};
const loaded: Loaded = {};
export const loadState = (): Record<keyof Loaded, boolean> => ({ embed: !!loaded.embed, detect: !!loaded.detect, asr: !!loaded.asr, llm: !!loaded.llm });

function once<K extends keyof Loaded>(key: K, load: () => NonNullable<Loaded[K]>): NonNullable<Loaded[K]> {
  if (!loaded[key]) {
    const p = load();
    loaded[key] = p as Loaded[K];
    (p as Promise<unknown>).catch(() => {
      loaded[key] = undefined; // allow a retry after a failed load
    });
  }
  return loaded[key] as NonNullable<Loaded[K]>;
}

export async function unload(key: keyof Loaded): Promise<void> {
  const p = loaded[key];
  loaded[key] = undefined;
  try {
    const m = (await p) as unknown as { dispose?: () => Promise<void>; model?: { dispose?: () => Promise<void> } } | undefined;
    await (m?.dispose?.() ?? m?.model?.dispose?.());
  } catch {
    /* already gone */
  }
}

// ───────────── image encoder (DINOv2) ─────────────
const embedder = () =>
  once("embed", async () => ({
    processor: await AutoProcessor.from_pretrained(MODELS.embed.id),
    model: await AutoModel.from_pretrained(MODELS.embed.id, { dtype: MODELS.embed.dtype }),
  }));

function l2(v: Float32Array | number[]): number[] {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return Array.from(v, (x) => x / n);
}

async function toRaw(jpeg: Buffer): Promise<RawImage> {
  const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return new RawImage(new Uint8ClampedArray(data), info.width, info.height, 3);
}

export type Pooling = "cls" | "mean" | "cls+mean";

/** Unit-length embedding of an image. Input must already be a sanitised JPEG. */
export async function embedImage(jpeg: Buffer, pooling: Pooling = "cls"): Promise<{ model: string; vector: number[] }> {
  const { model, processor } = await embedder();
  const inputs = await processor(await toRaw(jpeg));
  const out = await model(inputs);
  const h = out.last_hidden_state as { dims: number[]; data: Float32Array };
  const [, tokens, dim] = h.dims;
  const cls = h.data.slice(0, dim);
  if (pooling === "cls") return { model: MODELS.embed.version, vector: l2(cls) };
  const mean = new Float32Array(dim);
  for (let t = 1; t < tokens; t++) for (let d = 0; d < dim; d++) mean[d] += h.data[t * dim + d] / (tokens - 1);
  if (pooling === "mean") return { model: `${MODELS.embed.version}+mean`, vector: l2(mean) };
  return { model: `${MODELS.embed.version}+clsmean`, vector: l2([...l2(cls), ...l2(mean)]) };
}

// ───────────── object detector (YOLOS) ─────────────
export interface Detection { label: string; score: number; box: { xmin: number; ymin: number; xmax: number; ymax: number } }

export async function detectObjects(jpeg: Buffer, threshold = 0.5): Promise<Detection[]> {
  const detector = await once("detect", async () => {
    const p = (await pipeline("object-detection", MODELS.detect.id, { dtype: MODELS.detect.dtype })) as ObjectDetectionPipeline;
    // The published config resizes every image to 512 px on its short side (~1,600 tokens). A cat that fills a
    // useful share of the frame is still found at 320 px, at roughly a fifth of the CPU cost.
    const ip = (p as unknown as { processor: { image_processor?: { size: unknown }; feature_extractor?: { size: unknown } } }).processor;
    const target = ip.image_processor ?? ip.feature_extractor;
    if (target) target.size = { shortest_edge: 320, longest_edge: 512 };
    return p;
  });
  const out = (await detector(await toRaw(jpeg), { threshold })) as unknown as Detection[];
  return out.map((d) => ({ label: d.label, score: d.score, box: d.box }));
}

/** Crop to a detection box with a small margin. */
export async function cropTo(jpeg: Buffer, box: Detection["box"], margin = 0.08): Promise<Buffer> {
  const meta = await sharp(jpeg).metadata();
  const W = meta.width!, H = meta.height!;
  const mx = (box.xmax - box.xmin) * margin, my = (box.ymax - box.ymin) * margin;
  const left = Math.max(0, Math.floor(box.xmin - mx)), top = Math.max(0, Math.floor(box.ymin - my));
  const width = Math.min(W - left, Math.ceil(box.xmax - box.xmin + 2 * mx)), height = Math.min(H - top, Math.ceil(box.ymax - box.ymin + 2 * my));
  if (width < 32 || height < 32) return jpeg;
  return sharp(jpeg).extract({ left, top, width, height }).jpeg({ quality: 90 }).toBuffer();
}

export interface ImageAnalysis {
  cats: number;
  people: number;
  /** Benign, non-identifying things the detector saw (never people, vehicles or text). */
  objects: string[];
  embedding: { model: string; vector: number[] };
  usedCrop: boolean;
  /** Cat boxes as fractions of the frame (most confident first), so the app can ask which cat is meant. */
  catBoxes: { x: number; y: number; w: number; h: number }[];
}

const BENIGN = new Set(["bench", "potted plant", "bowl", "chair", "couch", "bed", "book", "backpack", "handbag", "umbrella", "bicycle", "cup", "bird", "suitcase", "vase", "teddy bear"]);

const area = (b: Detection["box"]) => Math.max(0, b.xmax - b.xmin) * Math.max(0, b.ymax - b.ymin);
function overlap(a: Detection["box"], b: Detection["box"]): { iou: number; contained: number } {
  const w = Math.max(0, Math.min(a.xmax, b.xmax) - Math.max(a.xmin, b.xmin)), h = Math.max(0, Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin));
  const inter = w * h;
  return { iou: inter / (area(a) + area(b) - inter || 1), contained: inter / (Math.min(area(a), area(b)) || 1) };
}
/** YOLOS has no built-in suppression, so one cat often yields several boxes. Keep the most confident of each overlapping group. */
export function suppress(dets: Detection[]): Detection[] {
  const kept: Detection[] = [];
  for (const d of [...dets].sort((a, b) => b.score - a.score)) {
    if (!kept.some((k) => { const o = overlap(k.box, d.box); return o.iou > 0.45 || o.contained > 0.7; })) kept.push(d);
  }
  return kept;
}

const DETECT_EDGE = 512;

/** Detect, then embed the single most confident cat (cropped) or the whole frame when no cat box is found. */
export async function analyseImage(jpeg: Buffer): Promise<ImageAnalysis> {
  const meta = await sharp(jpeg).metadata();
  const W = meta.width || 1, H = meta.height || 1;
  // detection runs on a smaller copy (much faster on CPU); boxes are scaled back to the full image for the crop
  const k = Math.min(1, DETECT_EDGE / Math.max(W, H));
  const small = k < 1 ? await sharp(jpeg).resize(Math.round(W * k), Math.round(H * k)).jpeg({ quality: 88 }).toBuffer() : jpeg;
  const dets = (await detectObjects(small, 0.5)).map((d) => ({ ...d, box: { xmin: d.box.xmin / k, ymin: d.box.ymin / k, xmax: d.box.xmax / k, ymax: d.box.ymax / k } }));
  const cats = suppress(dets.filter((d) => d.label === "cat" && d.score >= 0.6));
  const people = suppress(dets.filter((d) => d.label === "person" && d.score >= 0.7)).length;
  const objects = [...new Set(dets.filter((d) => BENIGN.has(d.label) && d.score >= 0.75).map((d) => d.label))];
  const target = cats[0];
  const embedding = await embedImage(target ? await cropTo(jpeg, target.box) : jpeg);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const catBoxes = cats.slice(0, 4).map((c) => ({
    x: clamp(c.box.xmin / W), y: clamp(c.box.ymin / H), w: clamp((c.box.xmax - c.box.xmin) / W), h: clamp((c.box.ymax - c.box.ymin) / H),
  }));
  return { cats: cats.length, people, objects, embedding, usedCrop: !!target, catBoxes };
}

// ───────────── speech to text (Whisper) ─────────────
/** 16 kHz mono PCM in [-1, 1]. */
export async function transcribe(pcm: Float32Array): Promise<{ model: string; text: string }> {
  const asr = await once("asr", () => pipeline("automatic-speech-recognition", MODELS.asr.id, { dtype: MODELS.asr.dtype }) as Promise<AutomaticSpeechRecognitionPipeline>);
  const out = (await asr(pcm, { chunk_length_s: 30 })) as { text: string };
  return { model: MODELS.asr.version, text: out.text.trim() };
}

// ───────────── small instruct model ─────────────
export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }

export async function generate(messages: ChatMessage[], opts: { maxTokens?: number; deadlineMs?: number } = {}): Promise<{ model: string; text: string; ms: number; timedOut: boolean }> {
  const gen = await once("llm", () => pipeline("text-generation", MODELS.llm.id, { dtype: MODELS.llm.dtype as "q4" }) as Promise<TextGenerationPipeline>);
  const stop = new InterruptableStoppingCriteria();
  const started = Date.now();
  const timer = opts.deadlineMs ? setTimeout(() => stop.interrupt(), opts.deadlineMs) : null;
  try {
    const out = (await gen(messages, {
      max_new_tokens: Math.min(opts.maxTokens ?? 160, 400), do_sample: false, repetition_penalty: 1.05, stopping_criteria: stop, return_full_text: false,
    } as Record<string, unknown>)) as unknown as { generated_text: string | ChatMessage[] }[];
    const g = out[0].generated_text;
    const text = typeof g === "string" ? g : (g.at(-1)?.content ?? "");
    return { model: MODELS.llm.version, text: text.trim(), ms: Date.now() - started, timedOut: !!opts.deadlineMs && Date.now() - started >= opts.deadlineMs };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Parse a RIFF/WAVE PCM16 mono 16 kHz buffer (what the browser uploads) into Float32 samples. */
export function wavToPcm(wav: Buffer, maxSeconds = 30): Float32Array {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") throw new Error("not_wav");
  let off = 12, fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  while (off + 8 <= wav.length) {
    const id = wav.toString("ascii", off, off + 4), size = wav.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { format: wav.readUInt16LE(off + 8), channels: wav.readUInt16LE(off + 10), rate: wav.readUInt32LE(off + 12), bits: wav.readUInt16LE(off + 22) };
    if (id === "data") {
      if (!fmt || fmt.format !== 1 || fmt.channels !== 1 || fmt.rate !== 16000 || fmt.bits !== 16) throw new Error("unsupported_wav");
      const n = Math.min(Math.floor(Math.min(size, wav.length - off - 8) / 2), maxSeconds * 16000);
      const pcm = new Float32Array(n);
      for (let i = 0; i < n; i++) pcm[i] = wav.readInt16LE(off + 8 + i * 2) / 32768;
      return pcm;
    }
    off += 8 + size + (size % 2);
  }
  throw new Error("no_data");
}
