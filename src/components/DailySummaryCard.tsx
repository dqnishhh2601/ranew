"use client";
// "Who to check first". Starts with the status engine's own order, then swaps in the local model's
// order when it is ready. Every line is the engine's wording for that cat — the model only ranks.
import { useEffect, useState } from "react";
import Link from "next/link";
import type { DailySummary, SummaryLine } from "@/server/ai/summary";

export function DailySummaryCard({ initial, revision, aiEnabled }: { initial: SummaryLine[]; revision: number; aiEnabled: boolean }) {
  const [summary, setSummary] = useState<DailySummary | null>(null);
  // the revision whose request has finished (with or without a usable answer)
  const [settled, setSettled] = useState<number | null>(null);
  const wanted = aiEnabled && initial.length > 1;
  const pending = wanted && settled !== revision;

  useEffect(() => {
    if (!wanted) return;
    const ctl = new AbortController();
    fetch("/api/summary", { signal: ctl.signal, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<DailySummary>) : null))
      .then((s) => { if (s && s.revision === revision) setSummary(s); setSettled(revision); })
      .catch(() => { if (!ctl.signal.aborted) setSettled(revision); });
    return () => ctl.abort();
  }, [revision, wanted]);

  if (initial.length === 0) return null;
  const current = summary && summary.revision === revision ? summary : null;
  const lines = current?.lines ?? initial;
  const ai = current?.source === "ai";
  return (
    <div className="mt-3 border-t border-cream-200 pt-3" data-testid="daily-summary" data-source={ai ? "ai" : "template"}>
      <h3 className="font-semibold">Who to check first</h3>
      {ai && current!.leadSource === "ai" && current!.lead ? <p className="text-cocoa-900" data-testid="summary-lead">{current!.lead}</p> : null}
      <ol className="mt-1 space-y-1">
        {lines.map((l, i) => (
          <li key={l.catId} className="flex gap-2">
            <span className="w-5 shrink-0 font-semibold text-cocoa-500">{i + 1}.</span>
            <span className="min-w-0"><Link href={`/cats/${l.catId}`} className="font-semibold underline decoration-cream-300 underline-offset-4">{l.name}</Link> <span className="text-cocoa-700">— {l.text}</span></span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-cocoa-500" aria-live="polite" data-testid="summary-source">
        {pending ? "Standard order shown. Asking the local language model to prioritise…"
          : ai ? "Order suggested by the language model on Ranew's server, from today's records. The reasons are Ranew's own records, not AI text."
            : !aiEnabled ? "Standard order from today's records (AI is switched off)."
              : current?.fallback && current.fallback !== "nothing_to_rank" ? "Standard order from today's records — the language model wasn't available or its answer was rejected."
                : "Standard order from today's records."}
      </p>
    </div>
  );
}
