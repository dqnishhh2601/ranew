// Explicit server adapter to the local inference worker: timeouts, one bounded retry on connection
// failures, typed output validation, and an outcome record that never contains the input.
import { z } from "zod";
import type { Tx } from "../db";

export type AiFailure = "disabled" | "timeout" | "unavailable" | "invalid_output" | "busy";
export type AiResult<T> = { ok: true; data: T; ms: number; model: string } | { ok: false; reason: AiFailure; ms: number };

export function aiEnabled(): boolean {
  return (process.env.AI_PROVIDER ?? "local") !== "off" && !!process.env.WORKER_URL;
}

/**
 * Generative writing help (bio drafts, caption ideas, calmer report wording). Off unless AI_WRITING=1: on a small
 * free server the language model is the slowest and hungriest part, and every one of these has a plain version
 * that works without it. Photo matching and voice-to-text do not depend on this switch.
 */
export function writingHelpEnabled(): boolean {
  return aiEnabled() && process.env.AI_WRITING === "1";
}

interface CallOptions<T> {
  path: "/analyse" | "/transcribe" | "/generate";
  body: Buffer | string;
  contentType: string;
  schema: z.ZodType<T>;
  timeoutMs: number;
  model: (data: T) => string;
}

export async function callWorker<T>(o: CallOptions<T>): Promise<AiResult<T>> {
  const started = Date.now();
  if (!aiEnabled()) return { ok: false, reason: "disabled", ms: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = o.timeoutMs - (Date.now() - started);
    if (remaining <= 250) break;
    try {
      const res = await fetch(`${process.env.WORKER_URL}${o.path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.WORKER_SECRET ?? ""}`, "Content-Type": o.contentType },
        body: typeof o.body === "string" ? o.body : new Uint8Array(o.body),
        signal: AbortSignal.timeout(remaining),
        cache: "no-store",
      });
      if (res.status === 429) return { ok: false, reason: "busy", ms: Date.now() - started };
      if (!res.ok) return { ok: false, reason: res.status >= 500 ? "unavailable" : "invalid_output", ms: Date.now() - started };
      const parsed = o.schema.safeParse(await res.json());
      if (!parsed.success) return { ok: false, reason: "invalid_output", ms: Date.now() - started };
      return { ok: true, data: parsed.data, ms: Date.now() - started, model: o.model(parsed.data) };
    } catch (e) {
      const name = (e as Error).name;
      if (name === "TimeoutError" || name === "AbortError") return { ok: false, reason: "timeout", ms: Date.now() - started };
      // connection refused / reset: the worker may be starting — retry once, briefly
      if (attempt === 0) await new Promise((r) => setTimeout(r, 300));
    }
  }
  return { ok: false, reason: Date.now() - started >= o.timeoutMs ? "timeout" : "unavailable", ms: Date.now() - started };
}

const OUTCOME = { disabled: "disabled", timeout: "timeout", unavailable: "error", invalid_output: "invalid_output", busy: "error" } as const;

/** Record what happened (task, provider, model, latency, outcome). Inputs and outputs are never stored. */
export async function recordRun(tx: Tx, task: string, r: AiResult<unknown>, override?: "rejected" | "invalid_output"): Promise<void> {
  await tx
    .exec("select api.log_ai_run($1, $2, $3, $4, $5)", [task, "local-worker", r.ok ? r.model : null, r.ms, override ?? (r.ok ? "ok" : OUTCOME[r.reason])])
    .catch(() => {});
}

// ── typed calls ──
const analysisSchema = z.object({
  cats: z.number().int().min(0),
  people: z.number().int().min(0),
  objects: z.array(z.string().max(30)).max(12),
  usedCrop: z.boolean(),
  catBoxes: z.array(z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0).max(1), h: z.number().min(0).max(1) })).max(4).default([]),
  embedding: z.object({ model: z.string().max(80), vector: z.array(z.number().finite()).min(8).max(2048) }),
});
export type ImageAnalysis = z.infer<typeof analysisSchema>;

export const analyseImage = (jpeg: Buffer) =>
  callWorker({ path: "/analyse", body: jpeg, contentType: "image/jpeg", schema: analysisSchema, timeoutMs: 40_000, model: (d) => d.embedding.model });

const transcriptSchema = z.object({ model: z.string().max(80), text: z.string().max(2000), silent: z.boolean() });
/** Ask the worker to start loading the speech model. Best effort: never throws, never waits for the load. */
export async function warmSpeech(): Promise<void> {
  if (!aiEnabled()) return;
  try {
    await fetch(`${process.env.WORKER_URL}/warm`, { method: "POST", headers: { Authorization: `Bearer ${process.env.WORKER_SECRET ?? ""}` }, body: "{}", cache: "no-store", signal: AbortSignal.timeout(2000) });
  } catch {
    /* the worker being away is handled when the recording is sent */
  }
}

export const transcribeWav = (wav: Buffer) =>
  callWorker({ path: "/transcribe", body: wav, contentType: "audio/wav", schema: transcriptSchema, timeoutMs: 30_000, model: (d) => d.model });

const generationSchema = z.object({ model: z.string().max(80), text: z.string().max(4000), ms: z.number(), timedOut: z.boolean() });
export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }

export async function generateText(messages: ChatMessage[], opts: { maxTokens: number; timeoutMs: number }): Promise<AiResult<{ text: string }>> {
  if (!writingHelpEnabled()) return { ok: false, reason: "disabled", ms: 0 };
  const r = await callWorker({
    path: "/generate", contentType: "application/json", schema: generationSchema, timeoutMs: opts.timeoutMs + 1500, model: (d) => d.model,
    body: JSON.stringify({ messages, maxTokens: opts.maxTokens, deadlineMs: opts.timeoutMs }),
  });
  if (!r.ok) return r;
  if (r.data.timedOut) return { ok: false, reason: "timeout", ms: r.ms };
  return { ok: true, data: { text: r.data.text }, ms: r.ms, model: r.model };
}

/** Pull the first JSON object out of model text. Returns null when there is none. */
export function extractJson(text: string): unknown | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}
