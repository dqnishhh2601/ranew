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
      {/* the card is as large as the screen allows while the line and the way on stay on the screen with it */}
      <div className="relative mx-auto mt-3 w-full short:mt-1" style={{ maxWidth: "max(11.5rem, min(21rem, calc((100dvh - 25.5rem) * 0.75)))" }}>
        {card.stage !== "met" ? (
          <>
            <div aria-hidden="true" className="pointer-events-none absolute -inset-x-10 -inset-y-6" style={{ background: "radial-gradient(closest-side, rgb(233 180 76 / 0.34), rgb(233 180 76 / 0.12) 55%, transparent 78%)" }} />
            <Art viewBox="0 0 300 400" preserve="xMidYMid meet" className="pointer-events-none absolute -inset-x-6 -top-5 bottom-0 z-10 overflow-visible">
              <Glint x={14} y={52} s={1.5} /><Glint x={288} y={30} s={1.9} /><Glint x={250} y={70} s={0.8} />
              <Glint x={-6} y={196} s={1.1} /><Glint x={306} y={232} s={1.3} /><Glint x={8} y={330} s={0.8} /><Glint x={296} y={352} s={0.9} />
            </Art>
          </>
        ) : null}
        <CollectCard as="div" card={card} reveal />
      </div>
      <p className="mx-auto mt-4 max-w-sm text-lg short:mt-2 short:text-base" data-testid="reveal-line">{line}</p>
      {children ? <div className="mx-auto mt-5 flex max-w-[19rem] flex-col gap-3 short:mt-3">{children}</div> : null}
    </section>
  );
}
