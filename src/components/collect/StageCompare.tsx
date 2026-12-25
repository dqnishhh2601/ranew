"use client";
// "How this card grew": every artwork the card has had so far, side by side, with the chosen one shown large.
// Later stages are not shown ahead of time; there is nothing here to chase.
import { useState } from "react";
import { cx } from "@/components/ui";
import { CHAPTER, type BaseMark } from "@/lib/fieldbook";
import { CollectCard, type CollectCardView } from "./CollectCard";

const ORDER = ["met", "helping", "friend"] as const;

export function StageCompare({ card }: { card: CollectCardView }) {
  const reached = ORDER.slice(0, ORDER.indexOf(card.stage) + 1);
  const [stage, setStage] = useState<(typeof ORDER)[number]>(card.stage);
  if (reached.length < 2) return null;
  const base: BaseMark = card.base;
  return (
    <section aria-labelledby="compare-title" className="mt-8 border-t border-hairline pt-5" data-testid="stage-compare">
      <h2 id="compare-title" className="font-display text-xl font-semibold">How this card grew</h2>
      <p className="mt-1 text-muted">The same photograph, in each artwork the card has had. Tap one to see it large.</p>
      <div role="group" aria-label="Show the card as it was at" className="mt-3 grid grid-cols-3 gap-3">
        {reached.map((s) => (
          <button key={s} type="button" aria-pressed={stage === s} onClick={() => setStage(s)} data-testid={`compare-${s}`}
            className={cx("min-h-12 rounded-[1.4rem] p-1.5 pb-2 text-center", stage === s ? "bg-cream-200 shadow-[inset_0_0_0_2px_#e9b44c]" : "hover:bg-cream-100")}>
            <span aria-hidden="true" className="block"><CollectCard as="div" card={{ ...card, stage: s, base }} /></span>
            {/* the full stage name where it fits; on the narrowest phones its last word, with the full name still spoken */}
            <span className="mt-1.5 block font-display text-sm font-semibold leading-tight max-[370px]:sr-only">{CHAPTER[s]}</span>
            <span aria-hidden="true" className="mt-1.5 hidden font-display text-sm font-semibold leading-tight max-[370px]:block">{CHAPTER[s].split(" ").pop()}</span>
          </button>
        ))}
      </div>
      <div className="mx-auto mt-5 w-full max-w-[16rem]" aria-live="polite" data-testid="compare-large" data-stage={stage}>
        <CollectCard key={stage} card={{ ...card, stage, base }} />
        <p className="mt-2 text-center text-sm text-muted">{stage === card.stage ? "As it is now" : "As it was"}</p>
      </div>
    </section>
  );
}
