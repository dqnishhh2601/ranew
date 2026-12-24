// npm run eval:voice — what does the local speech model make of the one voice fixture, fed straight from the file?
// This isolates the model from the browser's recorder (the browser test covers that path and records its own
// transcript). ONE synthetic voice, ONE sentence: this shows the pipeline works and how long it takes here.
// It says nothing about accents, background noise, other speakers or other sentences.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

process.env.RANEW_MODELS_DOWNLOAD ??= "0";
const { transcribe, MODELS } = await import("../worker/models");

const FIXTURE = path.join("tests", "fixtures", "voice-fed-mochi.wav");
const SPOKEN = "Fed Mochi half a can. She is limping.";
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean);

/** word-level edit distance (substitutions + insertions + deletions) */
function wordErrors(ref: string[], hyp: string[]): number {
  const d = Array.from({ length: ref.length + 1 }, (_, i) => [i, ...Array<number>(hyp.length).fill(0)]);
  for (let j = 1; j <= hyp.length; j++) d[0][j] = j;
  for (let i = 1; i <= ref.length; i++) {
    for (let j = 1; j <= hyp.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
  }
  return d[ref.length][hyp.length];
}

/** The fixture is in the format the test browser's fake microphone needs (not 16 kHz). Read it and resample here. */
function readWav16k(file: string): Float32Array {
  const b = readFileSync(file);
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let data: Buffer | null = null;
  for (let i = 12; i + 8 <= b.length; ) {
    const id = b.toString("ascii", i, i + 4), n = b.readUInt32LE(i + 4);
    if (id === "fmt ") fmt = { format: b.readUInt16LE(i + 8), channels: b.readUInt16LE(i + 10), rate: b.readUInt32LE(i + 12), bits: b.readUInt16LE(i + 22) };
    if (id === "data") data = b.subarray(i + 8, Math.min(b.length, i + 8 + n));
    i += 8 + n + (n & 1);
  }
  if (!fmt || !data || fmt.format !== 1 || fmt.bits !== 16) throw new Error("fixture must be 16-bit PCM WAV");
  const frames = Math.floor(data.length / (2 * fmt.channels));
  const mono = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let c = 0; c < fmt.channels; c++) sum += data.readInt16LE((f * fmt.channels + c) * 2);
    mono[f] = sum / fmt.channels / 32768;
  }
  if (fmt.rate === 16000) return mono;
  // average each block of input samples (a box filter): plain, but enough for speech going down to 16 kHz
  const ratio = fmt.rate / 16000, out = new Float32Array(Math.floor(frames / ratio));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * ratio), to = Math.min(frames, Math.max(from + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let k = from; k < to; k++) sum += mono[k];
    out[i] = sum / (to - from);
  }
  return out;
}

const pcm = readWav16k(FIXTURE);
const runs: { ms: number; text: string; cold: boolean }[] = [];
for (let i = 0; i < 4; i++) {
  const t = Date.now();
  const out = await transcribe(pcm);
  runs.push({ ms: Date.now() - t, text: out.text, cold: i === 0 });
  console.log(`[voice] run ${i + 1}${i === 0 ? " (includes loading the model)" : ""}: ${runs[i].ms} ms — "${out.text}"`);
}

const ref = words(SPOKEN);
const result = {
  generatedAt: new Date().toISOString(),
  kind: "measured on the development machine (CPU only)",
  model: MODELS.asr.version,
  fixture: { file: FIXTURE.replace(/\\/g, "/"), seconds: Math.round((pcm.length / 16000) * 10) / 10, spoken: SPOKEN, voice: "synthetic (text-to-speech), one speaker" },
  runs: runs.map((r) => ({ ...r, wordErrors: wordErrors(ref, words(r.text)), referenceWords: ref.length })),
  caveat: "One synthetic recording of one sentence. Not a measure of accuracy for real speakers, accents, noise or other phrases.",
};
mkdirSync(path.join("docs", "evidence"), { recursive: true });
writeFileSync(path.join("docs", "evidence", "voice-eval.json"), JSON.stringify(result, null, 2) + "\n");
console.log("[voice] wrote docs/evidence/voice-eval.json");
process.exit(0);
