// npm run models:pull — download the local model weights once (about 1 GB) into .models/.
export {};
process.env.RANEW_MODELS_DOWNLOAD = "1";
const { MODELS, MODEL_DIR, embedImage, detectObjects, transcribe, generate } = await import("./models");
const sharp = (await import("sharp")).default;

const only = process.argv.slice(2);
const want = (k: string) => only.length === 0 || only.includes(k);
console.log(`[models] cache: ${MODEL_DIR}`);
const img = await sharp({ create: { width: 256, height: 256, channels: 3, background: "#c9a27a" } }).jpeg().toBuffer();
const time = async (label: string, fn: () => Promise<unknown>) => {
  const t = Date.now();
  try {
    const r = await fn();
    console.log(`[models] ${label} ready in ${((Date.now() - t) / 1000).toFixed(1)} s`, r ?? "");
  } catch (e) {
    console.error(`[models] ${label} FAILED: ${(e as Error).message}`);
    process.exitCode = 1;
  }
};
if (want("embed")) await time(`embed  ${MODELS.embed.id}`, async () => `dims=${(await embedImage(img)).vector.length}`);
if (want("detect")) await time(`detect ${MODELS.detect.id}`, async () => `detections=${(await detectObjects(img)).length}`);
if (want("asr")) await time(`asr    ${MODELS.asr.id}`, async () => JSON.stringify((await transcribe(new Float32Array(16000))).text));
if (want("llm")) await time(`llm    ${MODELS.llm.id} (${MODELS.llm.dtype})`, async () => JSON.stringify((await generate([{ role: "user", content: "Reply with the single word: ready" }], { maxTokens: 5 })).text));
process.exit(process.exitCode ?? 0);
