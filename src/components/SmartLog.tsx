"use client";
// Smart log: say or type what you did → an editable draft → you confirm. Nothing is saved until Save.
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Sparkles, RotateCcw } from "lucide-react";
import type { ParsedAction, ParsedLog } from "@/lib/smartlog/rules";
import { EVENT_LABEL, type EventType } from "@/lib/types";
import { amountText } from "@/lib/format";
import { CatPortrait } from "./CatPortrait";
import { LogCareForm, type LogDraft, type RecentLine } from "./LogCareForm";
import { VoiceButton } from "./VoiceButton";
import { Button, Field, Notice, Textarea, cx } from "./ui";

export interface SmartCat { id: string; name: string; portraitPhotoId: string | null }
type AssistState =
  | { phase: "off" } | { phase: "pending" }
  | { phase: "done"; suggestions: EventType[]; concern: string | null; agreed: boolean; dropped: number }
  | { phase: "failed"; why: string };

const EXAMPLES = ["Fed Mochi half a can, she's limping", "Left food for Oreo but didn't see him", "Brushed Ginger and gave her water at 8am"];

export function SmartLog({ cats, recentByCat, nowLocal, timeZoneLabel }: { cats: SmartCat[]; recentByCat: Record<string, RecentLine[]>; nowLocal: string; timeZoneLabel: string }) {
  const [text, setText] = useState("");
  const [voice, setVoice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "warning" | "error"; text: string } | null>(null);
  const [draft, setDraft] = useState<{ parsed: ParsedLog; text: string; voice: boolean; n: number } | null>(null);
  const [catId, setCatId] = useState<string | null>(null);
  const [assist, setAssist] = useState<AssistState>({ phase: "off" });
  const run = useRef(0);

  const parse = async () => {
    const said = text.trim();
    if (said.length < 2 || busy) return;
    setBusy(true);
    setMessage(null);
    const id = ++run.current;
    try {
      const res = await fetch("/api/smartlog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: said, mode: "rules", voice }) });
      const data = (await res.json().catch(() => ({}))) as { draft?: ParsedLog; aiAvailable?: boolean; assist?: "on" | "off"; error?: { message: string } };
      if (id !== run.current) return;
      if (!res.ok || !data.draft) {
        setMessage({ tone: "error", text: res.status === 401 ? "Your session has ended. Sign in again in a new tab — your words are still here." : data.error?.message ?? "We couldn't draft that. Try again, or use Log care." });
      } else {
        setDraft({ parsed: data.draft, text: said, voice, n: id });
        setCatId(data.draft.catId);
        if (data.aiAvailable) {
          setAssist({ phase: "pending" });
          void secondOpinion(said, id);
        } else setAssist({ phase: "failed", why: data.assist === "off" ? "off" : "disabled" });
      }
    } catch {
      if (id === run.current) setMessage({ tone: "error", text: "We couldn't reach Ranew. Your words are still here — check your connection and try again." });
    }
    if (id === run.current) setBusy(false);
  };

  const secondOpinion = async (said: string, id: number) => {
    try {
      const res = await fetch("/api/smartlog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: said, mode: "assist" }), signal: AbortSignal.timeout(30_000) });
      const data = (await res.json().catch(() => ({}))) as { status?: string; suggestions?: ParsedAction[]; concern?: string | null; agreed?: boolean; dropped?: number };
      if (id !== run.current) return;
      if (data.status === "ok") setAssist({ phase: "done", suggestions: (data.suggestions ?? []).map((s) => s.type), concern: data.concern ?? null, agreed: !!data.agreed, dropped: data.dropped ?? 0 });
      else setAssist({ phase: "failed", why: data.status ?? "unavailable" });
    } catch {
      if (id === run.current) setAssist({ phase: "failed", why: "timeout" });
    }
  };

  const reset = () => {
    run.current++;
    setDraft(null);
    setCatId(null);
    setAssist({ phase: "off" });
    setBusy(false);
  };

  const initial: LogDraft | null = useMemo(() => {
    if (!draft) return null;
    const p = draft.parsed;
    const stated = p.actions.filter((a) => a.support === "stated");
    const fed = stated.find((a) => a.type === "fed");
    return {
      actions: stated.map((a) => a.type),
      amount: fed?.amount ?? null,
      unit: fed?.unit ?? null,
      groomDetail: stated.find((a) => a.type === "groomed")?.detail ?? null,
      vetDetail: stated.find((a) => a.type === "vet")?.detail ?? null,
      seen: p.directlySeen,
      localTime: p.time.kind === "stated" ? p.time.localTime : null,
      note: p.observation ?? "",
      followUpOffer: p.concern ? { category: p.concern.category, note: p.concern.phrase } : null,
      source: draft.voice ? "smart_voice" : "smart_text",
    };
  }, [draft]);

  if (!draft || !initial) {
    return (
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void parse(); }}>
        <Field label="What did you do?" htmlFor="smart-text" hint="One or two short sentences. You'll check every detail before anything is saved.">
          <Textarea id="smart-text" value={text} onChange={(e) => { setText(e.target.value); setVoice(false); }} rows={3} maxLength={400} placeholder="Fed Mochi half a can, she's limping" aria-describedby="smart-text-hint" />
        </Field>
        <VoiceButton disabled={busy} onMessage={setMessage} onText={(t) => { setText(t); setVoice(true); }} />
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
        <div>
          <p className="mb-2 text-sm font-semibold text-cocoa-700">Try an example</p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((e) => <button key={e} type="button" onClick={() => { setText(e); setVoice(false); }} className="min-h-12 rounded-2xl bg-white px-3 text-left text-cocoa-900 ring-1 ring-inset ring-cream-300 hover:bg-cream-100">“{e}”</button>)}
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || text.trim().length < 2} className="flex-1" data-testid="smart-draft">{busy ? "Drafting…" : "Draft my log"}</Button>
          <Link href="/add" className="inline-flex min-h-12 items-center rounded-2xl px-4 font-semibold text-cocoa-700 ring-1 ring-inset ring-cream-300">Cancel</Link>
        </div>
      </form>
    );
  }

  const p = draft.parsed;
  const stated = p.actions.filter((a) => a.support === "stated");
  const inferred = p.actions.filter((a) => a.support === "inferred").map((a) => a.type);
  const modelSuggested = assist.phase === "done" ? assist.suggestions : [];
  const suggested = [...new Set([...inferred, ...modelSuggested])];
  const cat = cats.find((c) => c.id === catId) ?? null;
  const mentioned = new Set(p.cats.map((c) => c.id));
  const ordered = [...cats].sort((a, b) => Number(mentioned.has(b.id)) - Number(mentioned.has(a.id)) || a.name.localeCompare(b.name));
  const nothing = stated.length === 0 && suggested.length === 0;

  return (
    <div className="space-y-5">
      <section aria-labelledby="understood" className="rounded-[var(--radius-card)] bg-white p-4 shadow-card ring-1 ring-cream-200" data-testid="smart-understood">
        <div className="flex items-start justify-between gap-3">
          <h2 id="understood" className="flex items-center gap-2 font-display text-xl font-semibold"><Sparkles className="size-5 text-ember-600" aria-hidden="true" />Draft from your words</h2>
          <button type="button" onClick={reset} className="inline-flex min-h-12 items-center gap-1.5 rounded-2xl px-3 font-semibold text-ember-700 ring-1 ring-inset ring-cream-300"><RotateCcw className="size-4" aria-hidden="true" />Start over</button>
        </div>
        <p className="mt-1 text-cocoa-700 [overflow-wrap:anywhere]">“{draft.text}”</p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
          <dt className="font-semibold text-cocoa-700">Cat</dt>
          <dd data-testid="smart-cat">{cat ? cat.name : <span className="font-semibold text-ember-700">Choose below</span>}</dd>
          <dt className="font-semibold text-cocoa-700">Did</dt>
          <dd data-testid="smart-actions">{stated.length ? stated.map((a) => [EVENT_LABEL[a.type], a.type === "fed" ? amountText(a.amount, a.unit) : a.detail].filter(Boolean).join(" ")).join(" · ") : <span className="font-semibold text-ember-700">Nothing recorded</span>}</dd>
          <dt className="font-semibold text-cocoa-700">When</dt>
          <dd data-testid="smart-time">{p.time.kind === "stated" ? `As you said: ${p.time.phrase}` : p.time.kind === "vague" ? <span className="font-semibold text-ember-700">“{p.time.phrase}” — set the time below</span> : "Just now"}</dd>
          {p.observation ? (<><dt className="font-semibold text-cocoa-700">Noticed</dt><dd data-testid="smart-note">“{p.observation}”</dd></>) : null}
        </dl>
        {p.uncertainties.length ? (
          <ul className="mt-3 space-y-1 rounded-2xl bg-apricot-100 p-3 text-cocoa-900" data-testid="smart-uncertain">
            {p.uncertainties.map((u) => <li key={u} className="flex gap-2"><span aria-hidden="true">•</span><span>{u}</span></li>)}
          </ul>
        ) : null}
        <p className="mt-3 text-sm text-cocoa-700" aria-live="polite" data-testid="smart-assist">
          {assist.phase === "pending" ? "Checked by rules. Asking the local language model for a second opinion…"
            : assist.phase === "done" ? (assist.agreed ? "Checked by rules and by the local language model — they agree." : "The local language model had a suggestion — it's offered below, not added.")
              : assist.phase === "failed" ? (assist.why === "off"
                ? "Drafted by fixed rules from your words, not by a language model. Check each field."
                : "Checked by rules only — the language model isn't available right now. Everything still works.") : null}
        </p>
      </section>

      {nothing ? (
        <Notice tone="info" title="Nothing to save from that">
          Ranew only records things you said you did. If you did something, choose it below — or <button type="button" onClick={reset} className="font-semibold underline">rephrase</button>.
        </Notice>
      ) : null}

      {!cat ? (
        <fieldset data-testid="smart-pick-cat">
          <legend className="mb-2 font-semibold">Which cat is this about?</legend>
          <div className="grid grid-cols-2 gap-2 min-[430px]:grid-cols-3">
            {ordered.map((c) => (
              <button key={c.id} type="button" onClick={() => setCatId(c.id)}
                className={cx("flex min-h-16 items-center gap-2 rounded-2xl bg-white p-2 text-left font-semibold ring-1 ring-inset hover:bg-cream-100", mentioned.has(c.id) ? "ring-2 ring-ember-600" : "ring-cream-300")}>
                <CatPortrait photoId={c.portraitPhotoId} name={c.name} className="size-11 shrink-0 rounded-xl" alt="" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{c.name}</span>
              </button>
            ))}
          </div>
        </fieldset>
      ) : (
        <>
          {p.cats.length !== 1 || p.cats[0].fuzzy ? (
            <p className="text-cocoa-700">Logging for <strong className="font-semibold text-cocoa-900">{cat.name}</strong>. <button type="button" className="font-semibold text-ember-700 underline" onClick={() => setCatId(null)}>Change cat</button></p>
          ) : null}
          <LogCareForm key={`${draft.n}:${cat.id}`} cat={cat} timeZoneLabel={timeZoneLabel} nowLocal={nowLocal} recent={recentByCat[cat.id] ?? []} initial={initial} cancelHref="/add"
            suggested={suggested} suggestedNote={modelSuggested.length ? "The local model thinks you may also have done:" : "Possibly also:"} />
        </>
      )}
    </div>
  );
}
