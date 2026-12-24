"use client";
import { useState } from "react";
import { cx } from "@/components/ui";
import { CHAPTER, type BaseMark, type Stage } from "@/lib/fieldbook";
import { FieldbookCard } from "./FieldbookCard";

type Step = { stage: Exclude<Stage, "browse">; base: BaseMark; label: string; text: string };
const STEPS: Step[] = [
  { stage: "met", base: "met", label: CHAPTER.met, text: "You see a cat yourself, check it against the profile and save the sighting. A small stamp lands on the card. Seeing the same cat again changes nothing." },
  { stage: "helping", base: "met", label: CHAPTER.helping, text: "A moderator posts an everyday request, such as checking a profile detail. You do it, and a different neighbour confirms it. The card gains a hand-drawn border." },
  { stage: "friend", base: "met", label: CHAPTER.friend, text: "After confirmed help on three different days, the drawing is finished and the cat's approved story sits beside it. Feeding more, or more often, never moves a card." },
];

/**
 * A walk-through for guests. Everything here lives in this component's state: nothing is sent to the
 * server, nothing is saved, and it never touches a real card.
 */
export function SampleReplay() {
  const [i, setI] = useState(0);
  const step = STEPS[i];
  return (
    <section aria-labelledby="sample-title" data-testid="sample-replay" className="text-ink">
      <h2 id="sample-title" className="font-display text-xl font-semibold">Sample card</h2>
      <p className="text-sm font-semibold" data-testid="sample-label">Sample — not saved</p>
      <p className="mt-1 text-muted">A made-up cat, to show how a card grows. Tap through the three chapters.</p>
      <div role="group" aria-label="Sample chapters" className="mt-3 flex flex-wrap gap-2">
        {STEPS.map((s, n) => (
          <button key={s.stage} type="button" aria-pressed={n === i} onClick={() => setI(n)}
            className={cx("min-h-12 rounded-xl border px-4 py-2 font-semibold leading-tight", n === i ? "border-ink bg-apricot text-ink" : "border-line bg-paper text-ink")}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {/* keyed so the short reveal plays again for each chapter */}
        <FieldbookCard key={step.stage} sample reveal
          card={{ name: "Sample cat", stage: step.stage, base: step.base, metOn: null, fact: null, portraitPhotoId: null }} />
      </div>
      <p className="mt-3" aria-live="polite">{step.text}</p>
    </section>
  );
}
