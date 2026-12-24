// Small local inference worker. Listens on 127.0.0.1 only, requires a shared secret, keeps models warm,
// runs one job per model at a time with a short queue, and never logs or stores request bodies.
import http from "node:http";
import { MODELS, analyseImage, generate, loadState, transcribe, unload, wavToPcm, type ChatMessage } from "./models";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* env may already be set by the launcher */
}
const PORT = Number(new URL(process.env.WORKER_URL ?? "http://127.0.0.1:8791").port || 8791);
const SECRET = process.env.WORKER_SECRET ?? "";
const MAX_BODY = 9 * 1024 * 1024;
const MAX_QUEUE = 4;

// one lane per model family: a slow text generation never blocks image matching
const lanes: Record<string, { tail: Promise<unknown>; depth: number }> = {};
class Busy extends Error {}
function enqueue<T>(lane: string, job: () => Promise<T>): Promise<T> {
  const l = (lanes[lane] ??= { tail: Promise.resolve(), depth: 0 });
  if (l.depth >= MAX_QUEUE) return Promise.reject(new Busy());
  l.depth++;
  const run = l.tail.then(job, job);
  l.tail = run.catch(() => {}).finally(() => l.depth--);
  return run;
}

// unload the two larger models after idling, to give memory back
const lastUsed: Record<string, number> = {};
setInterval(() => {
  for (const key of ["asr", "llm"] as const) {
    if (loadState()[key] && Date.now() - (lastUsed[key] ?? 0) > 10 * 60_000 && !lanes[key]?.depth) void unload(key);
  }
}, 60_000).unref();

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("too_large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const send = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const route = `${req.method} ${req.url?.split("?")[0]}`;
  try {
    if (route === "GET /health") return send(res, 200, { ok: true, loaded: loadState(), models: MODELS });
    if (!SECRET || req.headers.authorization !== `Bearer ${SECRET}`) return send(res, 401, { error: "unauthorised" });
    const body = await readBody(req);

    if (route === "POST /analyse") {
      const out = await enqueue("image", () => analyseImage(body));
      return send(res, 200, { ...out, ms: Date.now() - started });
    }
    if (route === "POST /transcribe") {
      const pcm = wavToPcm(body, 30);
      let energy = 0;
      for (const x of pcm) energy += x * x;
      const rms = Math.sqrt(energy / Math.max(1, pcm.length));
      // Whisper invents words for silence, so near-silent audio is rejected instead of transcribed.
      if (pcm.length < 16000 * 0.4 || rms < 0.004) return send(res, 200, { model: MODELS.asr.version, text: "", silent: true, ms: Date.now() - started });
      lastUsed.asr = Date.now();
      const out = await enqueue("asr", () => transcribe(pcm));
      return send(res, 200, { ...out, silent: false, ms: Date.now() - started });
    }
    if (route === "POST /warm") {
      // Start loading the speech model while the person is still talking, so the first note is not a cold start.
      // Answers at once; the load continues in the model's own lane and its result is discarded.
      if (!loadState().asr && !lanes.asr?.depth) {
        lastUsed.asr = Date.now();
        void enqueue("asr", () => transcribe(new Float32Array(8000))).catch(() => {});
      }
      return send(res, 202, { warming: true });
    }
    if (route === "POST /generate") {
      const input = JSON.parse(body.toString("utf8")) as { messages: ChatMessage[]; maxTokens?: number; deadlineMs?: number };
      if (!Array.isArray(input.messages) || JSON.stringify(input.messages).length > 12_000) return send(res, 400, { error: "bad_request" });
      lastUsed.llm = Date.now();
      const out = await enqueue("llm", () => generate(input.messages, { maxTokens: input.maxTokens, deadlineMs: Math.min(input.deadlineMs ?? 20_000, 60_000) }));
      return send(res, 200, out);
    }
    return send(res, 404, { error: "not_found" });
  } catch (e) {
    if (e instanceof Busy) return send(res, 429, { error: "busy" });
    const msg = (e as Error).message;
    const client = ["too_large", "not_wav", "unsupported_wav", "no_data"].includes(msg) || msg.startsWith("Unexpected") || msg.includes("JSON");
    console.error(`[worker] ${route} failed (${client ? "bad input" : (e as Error).name})`); // never the payload
    return send(res, client ? 400 : 500, { error: client ? msg : "inference_failed" });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[worker] listening on 127.0.0.1:${PORT} · speech and language models load on first use`);
  // The two small image models are loaded straight away so the first Identify or photo check is not a cold start.
  if (process.env.WORKER_PRELOAD !== "0") {
    void (async () => {
      const sharp = (await import("sharp")).default;
      const blank = await sharp({ create: { width: 224, height: 224, channels: 3, background: "#c9a27a" } }).jpeg().toBuffer();
      const t = Date.now();
      await enqueue("image", () => analyseImage(blank));
      console.log(`[worker] image models ready (${Date.now() - t} ms)`);
    })().catch(() => console.log("[worker] image models not loaded yet (run `npm run models:pull` if they are missing)"));
  }
});
