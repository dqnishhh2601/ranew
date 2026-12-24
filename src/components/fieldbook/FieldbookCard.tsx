// The keepsake card. Three states that look different at a glance:
//   met / introduced  plain paper, the portrait, one mark (round stamp for a sighting, lettered tag otherwise)
//   helping           the same card with a hand-drawn Yishun border in ink
//   friend            the border filled in as a finished scene, the portrait under an arch
// The picture is the cat's current approved portrait; everything around it is authored SVG and CSS.
import { CatMark, cx } from "@/components/ui";
import { chapterName, dateLabel, stampDate, type BaseMark, type Stage } from "@/lib/fieldbook";
import { BlockArt, CanopyArt, FieldbookStyles, GroundArt, IntroducedMark, StampMark, TrunkArt } from "./art";
import { Portrait } from "./Portrait";

export interface CardView {
  name: string;
  stage: Exclude<Stage, "browse">;
  base: BaseMark;
  metOn: string | null;
  fact: string | null;
  portraitPhotoId: string | null;
  portraitFocus?: { x: number; y: number } | null;
}

export function FieldbookCard({ card, size = "full", reveal = false, sample = false, className }: {
  card: CardView;
  /** "tile" is the small album version: portrait, mark and name only. */
  size?: "full" | "tile";
  /** Play the short stamp/unfold once. The finished card is what is rendered; the motion only leads up to it. */
  reveal?: boolean;
  /** Guest sample: a drawn cat instead of a photograph. */
  sample?: boolean;
  className?: string;
}) {
  const { stage, base } = card;
  const tone = stage === "friend" ? "colour" : "line";
  const scene = stage !== "met";
  const chapter = chapterName(stage, base);
  const full = size === "full";
  return (
    <figure data-testid="fieldbook-card" data-stage={stage} data-base={base ?? "none"}
      className={cx("fb-paper relative isolate m-0 w-full overflow-hidden rounded-[1.25rem] border border-line text-ink", reveal && "fb-reveal", full && "mx-auto max-w-[22rem]", className)}>
      <FieldbookStyles />
      <div className={cx("relative px-[13.6%] pt-[14.4%]", stage === "friend" && "bg-water/45")}>
        {scene ? (
          <div className="fb-scene pointer-events-none absolute inset-0">
            <CanopyArt tone={tone} className="absolute inset-x-0 top-0 w-full" />
            <BlockArt tone={tone} className="absolute bottom-0 left-0 w-[13.6%]" />
            <TrunkArt tone={tone} className="absolute bottom-0 right-0 w-[13.6%]" />
          </div>
        ) : null}
        <div className={cx("relative aspect-square w-full overflow-hidden border-2 border-ink bg-paper", stage === "friend" ? "rounded-t-full rounded-b-lg" : "rounded-lg")}>
          {sample
            ? <div role="img" aria-label="A drawn sample cat" className="flex size-full items-center justify-center bg-apricot/60"><CatMark className="size-1/2 text-ink" /></div>
            : <Portrait photoId={card.portraitPhotoId} name={card.name} focus={card.portraitFocus} size={full ? "medium" : "thumb"} className="size-full" />}
        </div>
        {base === "met"
          ? <StampMark date={stampDate(card.metOn)} className="fb-stamp absolute -bottom-[3%] right-[3%] z-10 w-[40%]" />
          : <IntroducedMark className="fb-stamp absolute -bottom-[2%] right-[4%] z-10 w-[40%]" />}
      </div>
      {scene ? <GroundArt tone={tone} className={cx("fb-scene block w-full", stage === "friend" && "bg-water/45")} /> : <div className="pb-[7%]" />}
      <figcaption className={cx("relative border-t border-hairline bg-paper", full ? "px-5 pb-5 pt-3" : "px-3 pb-3 pt-2")}>
        <p className={cx("font-display font-semibold leading-tight [overflow-wrap:anywhere]", full ? "text-2xl" : "text-base")}>{card.name}</p>
        {chapter ? <p className={cx("text-sm font-semibold", full ? "mt-0.5" : "")} data-testid="fieldbook-chapter">{chapter}</p> : null}
        {full ? (
          <>
            <p className="mt-0.5 text-sm text-muted">{sample ? "Sample — not saved" : base === "met" ? `Met ${dateLabel(card.metOn)}` : "Introduced through a neighbour's request"}</p>
            {card.fact ? <p className="mt-2 text-base leading-snug [overflow-wrap:anywhere]">{card.fact}</p> : null}
          </>
        ) : null}
      </figcaption>
    </figure>
  );
}
