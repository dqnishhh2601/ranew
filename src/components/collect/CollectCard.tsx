// The collectible card. Three stages that differ in composition, not in a badge:
//   met      an ivory arch around the photograph, an ivory name plate and the first-encounter stamp
//   helping  a layered gold frame, hibiscus and leaves growing up both lower corners, a petrol name plate
//   friend   the same frame with a beaded inner line, and a finished Yishun scene (evening sun, blocks, rain trees) in
//            the crown of the arch, with foliage overlapping the foot of the photograph
// The photograph is always the cat's current approved portrait, uncropped by any decoration that could hide
// markings: ornaments sit on the frame and the corners. Everything else is authored SVG and CSS.
import { cx } from "@/components/ui";
import { chapterName, stampDate, type BaseMark, type Stage } from "@/lib/fieldbook";
import { Portrait } from "@/components/fieldbook/Portrait";
import { ART, Art, BotanicalCorner, Crest, Glint, Leaf, Sprig, StampRound, YishunBackdrop } from "@/components/art/scenery";

export interface CollectCardView {
  id: string;
  name: string;
  stage: Exclude<Stage, "browse">;
  base: BaseMark;
  metOn: string | null;
  portraitPhotoId: string | null;
  portraitFocus?: { x: number; y: number } | null;
}

const ARCH = "50% 50% 7% 7% / 37.5% 37.5% 5.25% 5.25%";

export function CollectCard({ card, reveal = false, className, as: As = "figure" }: {
  card: CollectCardView;
  /** Play the short reveal once. The finished card is what is rendered; the motion only leads up to it. */
  reveal?: boolean;
  className?: string;
  as?: "figure" | "div";
}) {
  const { stage, base } = card;
  const chapter = chapterName(stage, base) ?? "";
  const gold = stage !== "met";
  const uid = `st-${card.id.slice(0, 8)}-${stage}`;
  const photoInset = gold ? "4.6cqw 4.6cqw 21% 4.6cqw" : "3.2cqw 3.2cqw 21% 3.2cqw";
  return (
    <As data-testid="fieldbook-card" data-stage={stage} data-base={base ?? "none"}
      aria-label={As === "div" ? undefined : `${card.name}'s card: ${chapter}`}
      className={cx("cc @container relative isolate m-0 aspect-[3/4] w-full select-none", reveal && "cc-reveal", className)}>
      <CardStyles />
      <div className="absolute inset-0 overflow-hidden" style={{ borderRadius: ARCH, background: gold ? ART.petrol : ART.ivory, boxShadow: "0 2px 4px rgb(0 0 0 / 0.35), 0 14px 30px -10px rgb(0 0 0 / 0.65)" }}>
        {stage === "friend" ? (
          <Art viewBox="0 0 300 400" className="cc-scene absolute inset-0 size-full"><YishunBackdrop id={uid} /></Art>
        ) : null}

        {/* the photograph: the same size at every stage, so the cat never gets smaller as the card grows */}
        <div className="cc-photo absolute overflow-hidden"
          style={stage === "friend"
            ? { inset: "19% 7.5% 21% 7.5%", borderRadius: "50% 50% 4% 4% / 40% 40% 4% 4%", boxShadow: `0 0 0 1cqw ${ART.gold}, 0 0 0 1.5cqw #7a5a12, 0 0.6cqw 3cqw 1.5cqw rgb(0 0 0 / 0.35)` }
            : { inset: photoInset, borderRadius: "50% 50% 3% 3% / 44% 44% 3% 3%" }}>
          <Portrait photoId={card.portraitPhotoId} name={card.name} focus={card.portraitFocus} className="size-full" />
        </div>

        {/* name plate */}
        <div className={cx("absolute inset-x-0 bottom-0 flex h-[21%] flex-col items-center justify-center px-[9cqw]", gold && "pb-[2.5cqw]")}
          style={gold ? { background: `linear-gradient(180deg, #17463f, ${ART.petrol})`, borderTop: `0.9cqw solid ${ART.gold}` } : { background: `linear-gradient(180deg, #fffaf0, ${ART.ivory})`, borderTop: `0.6cqw solid ${ART.gold}` }}>
          {stage === "met" ? (
            <Art viewBox="0 0 300 84" className="pointer-events-none absolute inset-0 size-full" preserve="none">
              <Sprig x={14} y={58} s={0.8} fill={ART.goldDeep} />
              <Sprig x={286} y={58} s={0.8} fill={ART.goldDeep} flip />
            </Art>
          ) : (
            <Art viewBox="0 0 120 40" className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto h-[62%] w-[46%] opacity-25" preserve="xMidYMax meet"><Crest /></Art>
          )}
          <p className={cx("relative max-w-full truncate text-center font-display font-bold leading-none", gold ? "text-ivory" : "text-petrol-900")} style={{ fontSize: "clamp(0.875rem, 10.5cqw, 2.6rem)" }}>
            {card.name}
          </p>
          {/* the stage, in words, on cards large enough to read it */}
          <p className={cx("relative mt-[1.6cqw] hidden max-w-full truncate text-center font-display font-semibold uppercase leading-none tracking-[0.06em] @[14rem]:block", gold ? "text-gold" : "text-[#8a6410]")} style={{ fontSize: "clamp(0.875rem, 4.7cqw, 1rem)" }}>
            {chapter}
          </p>
        </div>
        {/* growth: leaves and flowers on the frame and the corners, never across the face */}
        {stage === "helping" ? (
          <>
            <Art viewBox="0 0 150 150" className="cc-grow absolute bottom-[15%] left-[-4%] w-[36%]" preserve="xMinYMax meet"><BotanicalCorner /></Art>
            <Art viewBox="0 0 150 150" className="cc-grow absolute bottom-[15%] right-[-4%] w-[36%] -scale-x-100" preserve="xMinYMax meet"><BotanicalCorner /></Art>
            <Art viewBox="0 0 120 120" className="cc-grow absolute left-[-2%] top-[6%] w-[34%]" preserve="xMinYMin meet">
              <Leaf x={2} y={92} s={1.9} rotate={-66} fill={ART.leafDark} vein="#0f4a2a" />
              <Leaf x={8} y={100} s={1.6} rotate={-36} fill={ART.leaf} />
              <Leaf x={0} y={78} s={1.4} rotate={-92} fill={ART.leafMid} vein={ART.leaf} />
            </Art>
            <Art viewBox="0 0 120 120" className="cc-grow absolute right-[-2%] top-[6%] w-[34%] -scale-x-100" preserve="xMinYMin meet">
              <Leaf x={2} y={92} s={1.9} rotate={-66} fill={ART.leaf} />
              <Leaf x={8} y={100} s={1.6} rotate={-36} fill={ART.leafDark} vein="#0f4a2a" />
              <Leaf x={0} y={78} s={1.4} rotate={-92} fill={ART.leafMid} vein={ART.leaf} />
            </Art>
          </>
        ) : null}
        {stage === "friend" ? (
          <>
            {/* foliage overlaps the foot of the photograph, so the cat sits in the scene instead of on top of it */}
            <Art viewBox="0 0 150 150" className="cc-grow absolute bottom-[17%] left-[-5%] w-[40%]" preserve="xMinYMax meet"><BotanicalCorner rich /></Art>
            <Art viewBox="0 0 150 150" className="cc-grow absolute bottom-[17%] right-[-5%] w-[40%] -scale-x-100" preserve="xMinYMax meet"><BotanicalCorner rich /></Art>
          </>
        ) : null}
      </div>

      {/* the frame, above everything inside: ivory for a first meeting, layered gold once the card has grown */}
      <svg viewBox="0 0 300 400" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={`${uid}-gold`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff1b8" />
            <stop offset="0.22" stopColor="#e9b44c" />
            <stop offset="0.5" stopColor="#b8861f" />
            <stop offset="0.74" stopColor="#f6d27a" />
            <stop offset="1" stopColor="#a8741a" />
          </linearGradient>
        </defs>
        {gold ? (
          <>
            <path d="M6 376 V150 A144 144 0 0 1 294 150 V376 A18 18 0 0 1 276 394 H24 A18 18 0 0 1 6 376 Z" fill="none" stroke={`url(#${uid}-gold)`} strokeWidth="12" />
            <path d="M1.2 378 V150 A148.8 148.8 0 0 1 298.8 150 V378 A20.8 20.8 0 0 1 278 398.8 H22 A20.8 20.8 0 0 1 1.2 378 Z" fill="none" stroke="#7a5a12" strokeWidth="1.6" />
            <path d="M11.6 375 V150 A138.4 138.4 0 0 1 288.4 150 V375 A13 13 0 0 1 275.4 388.4 H24.6 A13 13 0 0 1 11.6 375 Z" fill="none" stroke="#fff6d6" strokeWidth="1.2" opacity="0.85" />
            {stage === "friend" ? <path d="M18 373 V150 A132 132 0 0 1 282 150 V373 A9 9 0 0 1 273 382 H27 A9 9 0 0 1 18 373 Z" fill="none" stroke={ART.gold} strokeWidth="1.6" strokeDasharray="1 5" strokeLinecap="round" /> : null}
          </>
        ) : (
          <>
            <path d="M4 378 V150 A146 146 0 0 1 296 150 V378 A18 18 0 0 1 278 396 H22 A18 18 0 0 1 4 378 Z" fill="none" stroke="#fffaf0" strokeWidth="8" />
            <path d="M0.8 378 V150 A149.2 149.2 0 0 1 299.2 150 V378 A21.2 21.2 0 0 1 278 399.2 H22 A21.2 21.2 0 0 1 0.8 378 Z" fill="none" stroke="#e7d3a0" strokeWidth="1.4" />
            <path d="M9.6 376 V150 A140.4 140.4 0 0 1 290.4 150 V376 A14 14 0 0 1 276.4 390 H23.6 A14 14 0 0 1 9.6 376 Z" fill="none" stroke={ART.gold} strokeWidth="1.8" />
          </>
        )}
        {stage === "friend" ? (
          <g className="cc-glint">
            <Glint x={40} y={96} s={1.2} />
            <Glint x={262} y={84} s={0.9} />
            <Glint x={278} y={250} s={0.7} />
          </g>
        ) : null}
      </svg>

      {/* the encounter stamp: on the frame's shoulder, clear of the face */}
      <svg viewBox="0 0 100 100" className="cc-stamp pointer-events-none absolute right-[-2%] w-[29%]" style={{ bottom: gold ? "24%" : "16%" }} aria-hidden="true" focusable="false">
        <circle cx="50" cy="50" r="47" fill={ART.ivory} />
        <StampRound id={uid} top="YISHUN" middle={base === "met" ? "MET" : "INTRO"} bottom={base === "met" ? stampDate(card.metOn) : "BY REQUEST"} />
      </svg>
    </As>
  );
}

/** Keyframes and the few rules utilities cannot express. React hoists and de-duplicates this by href. */
export function CardStyles() {
  return (
    <style href="ranew-collect-card" precedence="default">{`
.cc-stamp { transform: rotate(-12deg); transform-origin: 50% 50%; }
@keyframes cc-stamp { 0% { opacity: 0; transform: rotate(-26deg) scale(1.7); } 60% { opacity: 1; transform: rotate(-9deg) scale(0.94); } 100% { opacity: 1; transform: rotate(-12deg) scale(1); } }
@keyframes cc-rise { 0% { opacity: 0; transform: translateY(14%) scale(0.94); } 100% { opacity: 1; transform: none; } }
@keyframes cc-grow { 0% { opacity: 0; clip-path: inset(100% 0 0 0); } 100% { opacity: 1; clip-path: inset(0 0 0 0); } }
@keyframes cc-fade { 0% { opacity: 0; } 100% { opacity: 1; } }
.cc-reveal { animation: cc-rise 380ms cubic-bezier(0.2, 0.8, 0.3, 1) both; }
.cc-reveal .cc-stamp { animation: cc-stamp 380ms cubic-bezier(0.2, 0.9, 0.3, 1.2) 260ms both; }
.cc-reveal .cc-grow { animation: cc-grow 440ms ease-out 200ms both; }
.cc-reveal .cc-scene { animation: cc-fade 440ms ease-out 120ms both; }
.cc-reveal .cc-glint { animation: cc-fade 400ms ease-out 620ms both; }
@media (prefers-reduced-motion: reduce) { .cc-reveal, .cc-reveal .cc-stamp, .cc-reveal .cc-grow, .cc-reveal .cc-scene, .cc-reveal .cc-glint { animation: none !important; } }
`}</style>
  );
}
