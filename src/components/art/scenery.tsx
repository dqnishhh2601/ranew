// Original Ranew artwork, drawn by hand as SVG: rain trees, slab blocks, a sheltered walkway, a lamp, a pond,
// hibiscus and leaves. No borrowed assets and no generated images. The blocks carry no numbers and stand for no
// real address. Every piece is decorative (the words beside it carry the meaning) and is built from a few flat
// shapes so that the map and the cards can reuse it at any size.
import type { ReactNode } from "react";

export const ART = {
  leafDark: "#1f6b3c",
  leaf: "#2f8a4a",
  leafMid: "#4fae58",
  leafLight: "#86cf6c",
  trunk: "#7a5230",
  wall: "#fbefd6",
  wallShade: "#e9d3ad",
  roof: "#c9552b",
  roofDark: "#9c3d1c",
  window: "#7fb9c4",
  sky: "#bfe6ee",
  skyWarm: "#fde6bd",
  water: "#3fa9a8",
  waterLight: "#8fd8d2",
  path: "#f3e3bb",
  petal: "#f47a1f",
  petalDark: "#d9570a",
  gold: "#e9b44c",
  goldDeep: "#b8861f",
  ivory: "#fdf6e4",
  petrol: "#0d2b2b",
} as const;

type P = { x?: number; y?: number; s?: number; flip?: boolean };
const at = ({ x = 0, y = 0, s = 1, flip }: P) => `translate(${x} ${y}) scale(${flip ? -s : s} ${s})`;

/** A rain tree: about 60 wide and 70 tall, standing on (30, 70). */
export function Tree({ tone = 0, ...p }: P & { tone?: 0 | 1 | 2 }) {
  const dark = [ART.leafDark, "#1d6a47", "#2a7a36"][tone];
  const mid = [ART.leaf, "#2c8a5a", "#3f9a41"][tone];
  const light = [ART.leafMid, "#52b06c", "#6cbd54"][tone];
  return (
    <g transform={at(p)}>
      <path d="M28 70 q1 -14 -5 -24 l4 -1 q3 6 3 10 q1 -8 5 -13 l4 2 q-6 9 -5 26 Z" fill={ART.trunk} />
      <ellipse cx="30" cy="27" rx="29" ry="21" fill={dark} />
      <circle cx="13" cy="26" r="13" fill={dark} />
      <circle cx="47" cy="27" r="13" fill={dark} />
      <ellipse cx="27" cy="20" rx="21" ry="14" fill={mid} />
      <circle cx="43" cy="19" r="10" fill={mid} />
      <ellipse cx="22" cy="14" rx="11" ry="7" fill={light} />
      <circle cx="40" cy="14" r="5" fill={light} />
    </g>
  );
}

/** A low shrub, 40 wide and 20 tall, standing on (20, 20). */
export function Shrub(p: P) {
  return (
    <g transform={at(p)}>
      <ellipse cx="20" cy="13" rx="20" ry="9" fill={ART.leafDark} />
      <circle cx="11" cy="10" r="8" fill={ART.leaf} />
      <circle cx="26" cy="8" r="9" fill={ART.leaf} />
      <circle cx="22" cy="6" r="5" fill={ART.leafMid} />
    </g>
  );
}

/** A slab block seen from a corner: 78 wide, `floors` storeys tall, standing on its base line at y = 0 (drawn upwards). */
export function Block({ floors = 9, tint = 0, ...p }: P & { floors?: number; tint?: 0 | 1 }) {
  const h = floors * 9 + 8;
  const accent = tint ? "#e9a48d" : "#f0b9a0";
  const rows = Array.from({ length: floors }, (_, i) => -h + 10 + i * 9);
  return (
    <g transform={at(p)}>
      {/* side face, then the long front */}
      <path d={`M56 0 V${-h + 6} l22 8 V8 Z`} fill={ART.wallShade} />
      <path d={`M0 0 V${-h} h56 V0 Z`} fill={ART.wall} />
      <path d={`M-2 ${-h} h60 l22 8 v4 l-22 -8 h-60 Z`} fill={ART.roof} />
      <path d={`M20 0 V${-h} h8 V0 Z`} fill={accent} />
      {rows.map((y) => (
        <g key={y}>
          <path d={`M3 ${y} h14 v4 h-14 Z M31 ${y} h10 v4 h-10 Z M44 ${y} h9 v4 h-9 Z`} fill={ART.window} />
          <path d={`M60 ${y + 4} l14 5 v3.4 l-14 -5 Z`} fill="#c9b48a" />
        </g>
      ))}
      <path d="M22 0 v-8 h4 v8 Z" fill={ART.roofDark} />
    </g>
  );
}

/** A sheltered walkway: a tiled roof on posts, 120 wide and 34 tall, posts standing on y = 0. */
export function Shelter({ bays = 4, ...p }: P & { bays?: number }) {
  const w = bays * 30;
  return (
    <g transform={at(p)}>
      {Array.from({ length: bays + 1 }, (_, i) => <path key={i} d={`M${i * 30 - 1.5} 0 v-24 h3 v24 Z`} fill="#3b6e68" />)}
      <path d={`M-8 -22 l10 -12 h${w - 4} l10 12 Z`} fill={ART.roof} />
      <path d={`M-8 -22 h${w + 16} v3 h-${w + 16} Z`} fill={ART.roofDark} />
      {Array.from({ length: bays * 2 }, (_, i) => <path key={i} d={`M${6 + i * 15} -33 l-3 10`} stroke={ART.roofDark} strokeWidth="1" opacity="0.5" />)}
    </g>
  );
}

/** A park lamp, 10 wide and 46 tall, standing on (5, 0). */
export function Lamp(p: P) {
  return (
    <g transform={at(p)}>
      <path d="M4 0 v-36 h2 v36 Z" fill="#274744" />
      <path d="M0 -36 h10 l-2 -8 h-6 Z" fill="#274744" />
      <path d="M2 -37 h6 v3 h-6 Z" fill="#ffe49a" />
    </g>
  );
}

/** A pond with a ripple, drawn inside (0,0)–(120,40). */
export function Pond(p: P) {
  return (
    <g transform={at(p)}>
      <path d="M4 22 C4 8 34 2 64 3 C96 4 118 10 116 24 C114 36 84 40 56 39 C28 38 4 34 4 22 Z" fill={ART.water} />
      <path d="M22 20 q14 -6 30 -2 M58 28 q16 -5 34 0 M70 14 q10 -3 22 0" fill="none" stroke={ART.waterLight} strokeWidth="2" strokeLinecap="round" />
    </g>
  );
}

/** One pointed leaf from (0,0) to (40,0); rotate and scale it into place. */
export function Leaf({ fill = ART.leaf, vein = ART.leafDark, rotate = 0, ...p }: P & { fill?: string; vein?: string; rotate?: number }) {
  return (
    <g transform={`${at(p)} rotate(${rotate})`}>
      <path d="M0 0 C9 -13 28 -14 40 0 C28 13 9 13 0 0 Z" fill={fill} />
      <path d="M2 0 H36 M12 0 l6 -6 M12 0 l6 6 M22 0 l6 -5 M22 0 l6 5" fill="none" stroke={vein} strokeWidth="1.1" strokeLinecap="round" opacity="0.7" />
    </g>
  );
}

/** A hibiscus, about 44 across, centred on (0,0). */
export function Hibiscus({ rotate = 0, ...p }: P & { rotate?: number }) {
  return (
    <g transform={`${at(p)} rotate(${rotate})`}>
      {[0, 72, 144, 216, 288].map((a) => (
        <g key={a} transform={`rotate(${a})`}>
          <path d="M0 0 C-11 -8 -12 -22 0 -23 C12 -22 11 -8 0 0 Z" fill={ART.petal} />
          <path d="M0 -3 V-18" stroke={ART.petalDark} strokeWidth="1.2" strokeLinecap="round" />
        </g>
      ))}
      <circle r="4.6" fill={ART.petalDark} />
      <path d="M0 0 l9 -9" stroke="#ffd36b" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="10" cy="-10" r="2.4" fill="#ffd36b" />
    </g>
  );
}

/** A sprig: a curved stem with paired leaves, about 70 long, growing from (0,0) up and to the right. */
export function Sprig({ fill = ART.gold, rotate = 0, ...p }: P & { fill?: string; rotate?: number }) {
  const pairs = [10, 22, 34, 46, 57];
  return (
    <g transform={`${at(p)} rotate(${rotate})`}>
      <path d="M0 0 Q34 -6 66 -26" fill="none" stroke={fill} strokeWidth="1.8" strokeLinecap="round" />
      {pairs.map((t, i) => {
        const x = t, y = -(t * t) / 170;
        const k = 1 - i * 0.1;
        return (
          <g key={t} transform={`translate(${x} ${y}) rotate(${-14 - i * 4})`}>
            <path d={`M0 0 C3 ${-8 * k} ${11 * k} ${-11 * k} ${15 * k} ${-9 * k} C${11 * k} ${-2 * k} 5 1 0 0 Z`} fill={fill} />
            <path d={`M0 0 C4 ${6 * k} ${12 * k} ${8 * k} ${15 * k} ${5 * k} C${10 * k} 0 4 -1 0 0 Z`} fill={fill} opacity="0.85" />
          </g>
        );
      })}
    </g>
  );
}

/** A four-point glint, used sparingly on the finished card and in the reveal. Centred on (0,0), about 16 across. */
export function Glint({ fill = "#ffe49a", ...p }: P & { fill?: string }) {
  return <path transform={at(p)} d="M0 -8 C1 -2 2 -1 8 0 C2 1 1 2 0 8 C-1 2 -2 1 -8 0 C-2 -1 -1 -2 0 -8 Z" fill={fill} />;
}

/** The round first-encounter stamp: two rings, lettering on a curve and a short postmark. Centred on (50,50) in a 100 box. */
export function StampRound({ top, middle, bottom, ink = "#c2410c", id }: { top: string; middle: string; bottom: string; ink?: string; id: string }) {
  return (
    <g fill="none" stroke={ink}>
      <defs>
        <path id={`${id}-t`} d="M17 50 a33 33 0 0 1 66 0" />
        <path id={`${id}-b`} d="M14 50 a36 36 0 0 0 72 0" />
      </defs>
      <circle cx="50" cy="50" r="44" strokeWidth="3" />
      <circle cx="50" cy="50" r="39" strokeWidth="1" />
      <circle cx="50" cy="50" r="22" strokeWidth="1.2" strokeDasharray="2 2.4" />
      <g fill={ink} stroke="none" fontFamily="var(--font-display)" fontWeight="700" textAnchor="middle">
        <text fontSize="10.5" letterSpacing="2.2"><textPath href={`#${id}-t`} startOffset="50%">{top}</textPath></text>
        <text fontSize="8.5" letterSpacing="1.8"><textPath href={`#${id}-b`} startOffset="50%">{bottom}</textPath></text>
        <text x="50" y="55" fontSize="13" letterSpacing="0.5">{middle}</text>
      </g>
    </g>
  );
}

/** A whole SVG picture with nothing to read in it. */
export function Art({ viewBox, className, children, preserve = "xMidYMid slice" }: { viewBox: string; className?: string; children: ReactNode; preserve?: string }) {
  return <svg viewBox={viewBox} className={className} preserveAspectRatio={preserve} aria-hidden="true" focusable="false">{children}</svg>;
}

/**
 * The finished Yishun scene for a completed card, in the product's own colours: a warm evening sky with a low sun
 * and its rays in the crown of the arch, two blocks at the shoulders, and rain trees leaning in from both sides.
 * Drawn in a 300 × 400 box. The portrait is laid over the middle at full size, so all the detail is in the crown.
 * `time="day"` is the same place earlier on: a clear morning sky, a pale sun and no rays, for a card that has
 * started to grow but is not finished.
 */
export function YishunBackdrop({ id = "rn", time = "evening" }: { id?: string; time?: "day" | "evening" }) {
  const day = time === "day";
  return (
    <>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={day ? "#3f9fc4" : "#1a4a46"} />
          <stop offset="0.22" stopColor={day ? "#7cc7de" : "#2f6b63"} />
          <stop offset="0.42" stopColor={day ? "#c9ecf0" : "#f3c979"} />
          <stop offset="0.56" stopColor="#fdeecb" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff6d6" />
          <stop offset="0.45" stopColor="#ffe49a" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ffe49a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="300" height="400" fill={`url(#${id}-sky)`} />
      {/* sun and rays */}
      <g transform="translate(150 118)">
        {day ? null : Array.from({ length: 13 }, (_, i) => {
          const a = (-90 + (i - 6) * 13) * Math.PI / 180;
          return <path key={i} d={`M${Math.cos(a) * 34} ${Math.sin(a) * 34} L${Math.cos(a) * 118} ${Math.sin(a) * 118}`} stroke="#ffe49a" strokeWidth={i % 2 ? 2 : 4} strokeLinecap="round" opacity={i % 2 ? 0.35 : 0.5} />;
        })}
        <circle r="70" fill={`url(#${id}-glow)`} opacity={day ? 0.7 : 1} />
        <circle r="26" fill="#fff3c4" />
      </g>
      {day ? (
        <g fill="#ffffff" opacity="0.9">
          <path d="M64 62 a10 10 0 0 1 19 -4 a8 8 0 0 1 14 4 a7 7 0 0 1 -2 14 h-28 a7 7 0 0 1 -3 -14 Z" />
          <path d="M206 44 a8 8 0 0 1 15 -3 a6.5 6.5 0 0 1 11 3 a6 6 0 0 1 -2 12 h-22 a6 6 0 0 1 -2 -12 Z" />
        </g>
      ) : null}
      {/* blocks at the shoulders, rain trees leaning in */}
      <Block x={-8} y={236} s={1.0} floors={14} tint={1} />
      <Block x={228} y={236} s={1.0} floors={16} />
      <Tree x={-34} y={196} s={1.45} tone={1} />
      <Tree x={248} y={200} s={1.3} />
      {/* the middle distance: a sheltered walkway between the blocks, a lamp and low trees. A tall photograph
          covers these; a wide one stands below them */}
      <path d="M52 150 h196 v10 h-196 Z" fill="#4f9e4a" />
      <Tree x={70} y={92} s={0.8} tone={2} />
      <Shelter x={106} y={152} bays={3} s={0.98} />
      <Lamp x={206} y={152} s={0.8} />
      <Tree x={196} y={96} s={0.72} />
      <Shrub x={92} y={136} s={0.7} />
      <Tree x={36} y={150} s={0.8} tone={2} />
      <Tree x={214} y={146} s={0.8} tone={1} />
      <rect y="236" width="300" height="164" fill="#3f8f4f" />
    </>
  );
}

/** A small gold crest for the foot of an earned frame: a half sunburst in a 120 × 40 box, centred on (60, 40). */
export function Crest({ fill = ART.gold }: { fill?: string }) {
  return (
    <g>
      {Array.from({ length: 9 }, (_, i) => {
        const a = (-90 + (i - 4) * 20) * Math.PI / 180;
        return <path key={i} d={`M${60 + Math.cos(a) * 12} ${40 + Math.sin(a) * 12} L${60 + Math.cos(a) * (i % 2 ? 26 : 34)} ${40 + Math.sin(a) * (i % 2 ? 26 : 34)}`} stroke={fill} strokeWidth="3" strokeLinecap="round" />;
      })}
      <path d="M48 40 a12 12 0 0 1 24 0 Z" fill={fill} />
    </g>
  );
}

/** Leaves and hibiscus for one lower corner of a card. Drawn for the left corner in a 150 × 150 box; flip for the right. */
export function BotanicalCorner({ rich = false }: { rich?: boolean }) {
  return (
    <>
      <Leaf x={6} y={132} s={1.9} rotate={-58} fill={ART.leafDark} vein="#0f4a2a" />
      <Leaf x={10} y={138} s={1.7} rotate={-24} fill={ART.leaf} />
      <Leaf x={4} y={144} s={1.5} rotate={8} fill={ART.leafMid} vein={ART.leaf} />
      <Leaf x={30} y={146} s={1.2} rotate={-80} fill={ART.leaf} />
      <Hibiscus x={44} y={112} s={1.05} rotate={12} />
      {rich ? <Hibiscus x={78} y={136} s={0.72} rotate={-30} /> : null}
      {rich ? <Leaf x={70} y={148} s={1.1} rotate={-12} fill={ART.leafMid} vein={ART.leaf} /> : null}
    </>
  );
}
