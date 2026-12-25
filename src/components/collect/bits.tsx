// Small pieces shared by the Collection screens.
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { cx } from "@/components/ui";
import { CHAPTER, FRIEND_DAYS } from "@/lib/fieldbook";

/** The centred ivory title used on the game screens, with an optional way back. */
export function GameTitle({ title, back, children, as: As = "h1" }: { title: ReactNode; back?: { href: string; label: string }; children?: ReactNode; as?: "h1" | "h2" }) {
  return (
    <header className="relative mb-4 text-center">
      {back ? (
        <Link href={back.href} aria-label={back.label} className="absolute left-0 top-0 flex size-12 items-center justify-center rounded-full hover:bg-cream-100" data-testid="game-back">
          <ArrowLeft className="size-6" aria-hidden="true" />
        </Link>
      ) : null}
      <As className={cx("px-11 font-display font-bold text-ink [overflow-wrap:anywhere] [text-wrap:balance]", typeof title === "string" && title.length > 16 ? "text-[1.5rem] leading-[3rem]" : "text-[1.75rem] leading-[3rem]")}>{title}</As>
      {children ? <div className="mx-auto mt-1 max-w-md text-muted">{children}</div> : null}
    </header>
  );
}

/** A quiet top bar for a step inside a flow: the way back, and a small label saying where you are. The step's own
 *  heading is the screen's one title. */
export function StepBar({ back, label }: { back?: { href: string; label: string }; label: string }) {
  return (
    <div className="relative mb-1 flex min-h-12 items-center justify-center">
      {back ? (
        <Link href={back.href} aria-label={back.label} className="absolute left-0 top-0 flex size-12 items-center justify-center rounded-full hover:bg-cream-100" data-testid="game-back">
          <ArrowLeft className="size-6" aria-hidden="true" />
        </Link>
      ) : null}
      <p className="px-12 text-center font-display text-sm font-semibold uppercase tracking-[0.14em] text-gold" data-testid="step-label">{label}</p>
    </div>
  );
}

/** A label that says plainly that something is made up for the demo. */
export function FictionTag({ children = "Fictional demo", className }: { children?: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center rounded-full border border-gold px-2.5 py-0.5 text-sm font-semibold leading-snug text-gold", className)} data-testid="fiction-tag">{children}</span>;
}

/** How a card grows, in three plain lines. The same rules for everyone; nothing here can be bought with feeding. */
export function HowCardsGrow({ guest }: { guest: boolean }) {
  const rows: [string, string][] = guest ? [
    [CHAPTER.met, "Save a sighting after you have chosen which cat it is. A scan or a photo alone earns nothing."],
    [CHAPTER.helping, "Finish one demo task for that cat. The check that follows is simulated and says so."],
    [CHAPTER.friend, `Finish tasks on ${FRIEND_DAYS} different story days. Feeding more, or more often, never moves a card.`],
  ] : [
    [CHAPTER.met, "Save a sighting of a cat you saw yourself. Seeing the same cat again changes nothing."],
    [CHAPTER.helping, "Do a request a moderator posted, and have a different neighbour confirm it."],
    [CHAPTER.friend, `Confirmed help on ${FRIEND_DAYS} different days. Feeding more, or more often, never moves a card.`],
  ];
  return (
    <section aria-labelledby="how-title" className="mt-8">
      <h2 id="how-title" className="font-display text-xl font-semibold">How a card grows</h2>
      <dl className="mt-2 divide-y divide-hairline border-y border-hairline">
        {rows.map(([name, text]) => (
          <div key={name} className="py-3">
            <dt className="font-semibold">{name}</dt>
            <dd className="text-muted">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
