"use client";
// Voice note → text. Records in the browser, converts to 16 kHz mono WAV in memory and sends it to the
// server for transcription. Audio is never stored. If the microphone is unavailable or refused, typing still works.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square } from "lucide-react";
import { cx } from "./ui";

const MAX_SECONDS = 25;
type Phase = "idle" | "asking" | "recording" | "working";

function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

async function toWav16k(blob: Blob): Promise<Blob> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.min(Math.ceil(decoded.duration * 16000), 16000 * 30);
    const off = new OfflineAudioContext(1, Math.max(frames, 1), 16000);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const rendered = await off.startRendering();
    return encodeWav(rendered.getChannelData(0), 16000);
  } finally {
    void ctx.close();
  }
}

const noSubscribe = () => () => {};
const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

export function VoiceButton({ onText, onMessage, disabled }: { onText: (text: string) => void; onMessage: (m: { tone: "info" | "warning" | "error"; text: string } | null) => void; disabled?: boolean }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  // assume support while rendering on the server; the browser answers after hydration
  const supported = useSyncExternalStore(noSubscribe, canRecord, () => true);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    return () => {
      cancelled.current = true;
      if (timer.current) clearInterval(timer.current);
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const release = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  const finish = async () => {
    release();
    const blob = new Blob(chunks.current, { type: rec.current?.mimeType || "audio/webm" });
    chunks.current = [];
    if (cancelled.current) return;
    setPhase("working");
    try {
      const wav = await toWav16k(blob);
      const res = await fetch("/api/transcribe", { method: "POST", body: wav, headers: { "Content-Type": "audio/wav" } });
      const data = (await res.json().catch(() => ({}))) as { status?: string; text?: string; changes?: { heard: string; read: string }[]; error?: { message: string } };
      if (cancelled.current) return;
      if (res.status === 401) onMessage({ tone: "error", text: "Your session has ended. Sign in again in a new tab — nothing was saved." });
      else if (data.error) onMessage({ tone: "error", text: data.error.message });
      else if (data.status === "ok" && data.text) {
        onText(data.text);
        const fixes = (data.changes ?? []).map((c) => `“${c.heard}” as “${c.read}”`).join(", ");
        onMessage({ tone: "info", text: fixes
          ? `Here's what we heard. We read ${fixes} because it sounded like one of your cats' names — change it back if that's wrong, and check the rest before drafting.`
          : "Here's what we heard. Check it and fix anything that's wrong before drafting." });
      } else if (data.status === "timeout" || data.status === "busy") onMessage({ tone: "warning", text: "The speech model is still starting up on this server. Try once more in a moment, or type what you did instead." });
      else if (data.status === "silent") onMessage({ tone: "warning", text: "We couldn't hear anything. Try again a little closer to the microphone, or type instead." });
      else onMessage({ tone: "warning", text: "Voice notes aren't available right now. Type what you did instead — everything else works." });
    } catch {
      if (!cancelled.current) onMessage({ tone: "error", text: "We couldn't process that recording. Type what you did instead." });
    }
    if (!cancelled.current) setPhase("idle");
  };

  const start = async () => {
    onMessage(null);
    setPhase("asking");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (cancelled.current) return s.getTracks().forEach((t) => t.stop());
      stream.current = s;
      const r = new MediaRecorder(s);
      rec.current = r;
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => void finish();
      r.start();
      // start loading the speech model while the person talks (no audio is sent by this request)
      void fetch("/api/transcribe?warm=1", { method: "POST" }).catch(() => {});
      setSeconds(0);
      setPhase("recording");
      timer.current = setInterval(() => setSeconds((n) => {
        if (n + 1 >= MAX_SECONDS && r.state === "recording") r.stop();
        return n + 1;
      }), 1000);
    } catch (e) {
      release();
      setPhase("idle");
      const name = (e as Error).name;
      onMessage(name === "NotAllowedError" || name === "SecurityError"
        ? { tone: "warning", text: "Microphone access is off for Ranew. You can allow it in your browser's site settings, or simply type what you did." }
        : { tone: "warning", text: "No microphone was found. Type what you did instead." });
    }
  };

  if (!supported) return <p className="text-sm text-cocoa-700">Voice notes aren&apos;t supported in this browser. Typing works everywhere.</p>;

  const recording = phase === "recording";
  return (
    <div className="flex items-center gap-3">
      <button type="button" disabled={disabled || phase === "asking" || phase === "working"} data-testid="voice-button"
        onClick={() => (recording ? rec.current?.stop() : void start())} aria-pressed={recording}
        className={cx("inline-flex min-h-12 items-center gap-2 rounded-2xl px-4 font-semibold ring-1 ring-inset disabled:opacity-60",
          recording ? "bg-alert-700 text-white ring-alert-700" : "bg-surface text-cocoa-900 ring-cream-300 hover:bg-cream-100")}>
        {recording ? <Square className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
        {recording ? "Stop" : phase === "working" ? "Transcribing…" : phase === "asking" ? "Waiting for microphone…" : "Speak"}
      </button>
      <p className="text-sm text-cocoa-700" aria-live="polite">
        {recording ? `Recording… ${seconds}s of ${MAX_SECONDS}s` : phase === "working" ? "Turning your words into text on this server." : "Up to 25 seconds. Audio isn't kept."}
      </p>
    </div>
  );
}
