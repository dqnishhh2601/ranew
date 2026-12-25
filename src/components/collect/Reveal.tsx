// The moment a card arrives or grows: the stage name as the screen's title, the card with its new artwork
// animating in (still, under reduced motion), and one way on. Used after a first sighting and after a task.
import type { ReactNode } from "react";
import { Glint, Art } from "@/components/art/scenery";
import { chapterName, type BaseMark } from "@/lib/fieldbook";
import { CardStyles, CollectCard, type CollectCardView } from "./CollectCard";

export function Reveal({ card, base, line, children, quiet }: {
  card: CollectCardView; base: BaseMark; line: string; children?: ReactNode;
  /** The card did not change this time: a short confirmation with a small card, not a second fanfare. */
  quiet?: { title: string; done: number; of: number };
}) {
  if (quiet) {
    return (
      <section aria-labelledby="reveal-title" className="mx-auto max-w-md text-center" data-testid="reveal" data-stage={card.stage} data-quiet="1">
        <CardStyles />
        <h1 id="reveal-title" tabIndex={-1} className="font-display text-[1.625rem] font-bold leading-[3rem] text-ink outline-none">{quiet.title}</h1>
        <div className="mt-2 flex items-center gap-4 rounded-[1.5rem] border border-line bg-surface p-4 text-left">
          <div className="w-24 shrink-0"><CollectCard as="div" card={card} /></div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-xl font-semibold leading-tight">{quiet.done} of {quiet.of} story days</p>
            <ol className="mt-2 flex gap-2" aria-hidden="true">
              {Array.from({ length: quiet.of }, (_, i) => (
                <li key={i} className={i < quiet.done ? "h-2.5 flex-1 rounded-full bg-gold" : "h-2.5 flex-1 rounded-full bg-cream-300"} />
              ))}
            </ol>
            <p className="mt-2 text-sm text-muted" data-testid="reveal-line">{line}</p>
          </div>
        </div>
        {children ? <div className="mx-auto mt-5 flex max-w-[19rem] flex-col gap-3">{children}</div> : null}
      </section>
    );
  }
  return (
    <section aria-labelledby="reveal-title" className="overflow-x-clip text-center" data-testid="reveal" data-stage={card.stage}>
      <CardStyles />
      <h1 id="reveal-title" tabIndex={-1} className="whitespace-nowrap px-11 font-display text-[1.5rem] font-bold leading-[3rem] text-ink outline-none min-[380px]:text-[1.625rem]">{chapterName(card.stage, base)}</h1>
      {/* on a short phone the card is smaller, so the way on stays on the screen with it */}
      <div className="relative mx-auto mt-3 w-full max-w-[19rem] short:mt-1 short:max-w-[11.5rem]">
        {card.stage !== "met" ? (
          <Art viewBox="0 0 300 60" preserve="xMidYMid meet" className="pointer-events-none absolute -top-5 left-0 z-10 w-full">
            <Glint x={22} y={36} s={1.3} /><Glint x={280} y={22} s={1.6} /><Glint x={236} y={48} s={0.8} />
          </Art>
        ) : null}
        <CollectCard as="div" card={card} reveal />
      </div>
      <p className="mx-auto mt-4 max-w-sm text-lg short:mt-2 short:text-base" data-testid="reveal-line">{line}</p>
      {children ? <div className="mx-auto mt-5 flex max-w-[19rem] flex-col gap-3 short:mt-3">{children}</div> : null}
    </section>
  );
}
