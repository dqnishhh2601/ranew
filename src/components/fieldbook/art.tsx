// Original "Yishun sketchbook" artwork for the Fieldbook, drawn by hand as SVG: a flat block with corridor
// lines, a rain tree, a pond with reeds, a covered walkway and void-deck pillars. No borrowed assets, no
// generated images. Every piece is decorative (aria-hidden); the words beside it carry the meaning.
// Palette: ink lines on paper, with park green, water blue and apricot used only as fills.
import type { CSSProperties } from "react";

const INK = "#302720";
const PAPER = "#fffaf2";
const PARK = "#c8ddbb";
const WATER = "#bbdde4";
const APRICOT = "#ffd4ae";
const TERRACOTTA = "#a43f20";

const line = { fill: "none", stroke: INK, strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Keyframes and the few rules Tailwind cannot express. React hoists and de-duplicates this by href. */
export function FieldbookStyles() {
  return (
    <style href="ranew-fieldbook" precedence="default">{`
@keyframes fb-stamp { 0% { opacity: 0; transform: rotate(-22deg) scale(1.55); } 62% { opacity: 1; transform: rotate(-10deg) scale(0.95); } 100% { opacity: 1; transform: rotate(-12deg) scale(1); } }
@keyframes fb-unfold { 0% { opacity: 0; clip-path: inset(0 0 100% 0); } 100% { opacity: 1; clip-path: inset(0 0 0 0); } }
@keyframes fb-settle { 0% { opacity: 0; transform: translateY(8px); } 100% { opacity: 1; transform: none; } }
.fb-stamp { transform: rotate(-12deg); transform-origin: 62% 50%; }
.fb-reveal .fb-stamp { animation: fb-stamp 360ms cubic-bezier(0.2, 0.9, 0.3, 1.2) both; }
.fb-reveal .fb-scene { animation: fb-unfold 420ms ease-out both; }
.fb-toast { animation: fb-settle 300ms ease-out both; }
.fb-toast .fb-stamp { animation: fb-stamp 360ms cubic-bezier(0.2, 0.9, 0.3, 1.2) 80ms both; }
.fb-paper { background-color: ${PAPER}; background-image: radial-gradient(rgb(48 39 32 / 0.05) 0.6px, transparent 0.7px), radial-gradient(rgb(48 39 32 / 0.035) 0.6px, transparent 0.7px); background-size: 13px 13px, 19px 19px; background-position: 0 0, 7px 11px; }
@media (prefers-reduced-motion: reduce) { .fb-reveal .fb-stamp, .fb-reveal .fb-scene, .fb-toast, .fb-toast .fb-stamp { animation: none !important; } }
`}</style>
  );
}

type Tone = "line" | "colour";

/** Rain tree canopy along the top edge. */
export function CanopyArt({ tone, className, style }: { tone: Tone; className?: string; style?: CSSProperties }) {
  // one closed blob: scalloped crown from left to right, then a shallower scalloped underside back again
  const canopy = "M106 29 q2 -11 18 -9 q5 -12 21 -10 q9 -10 25 -6 q12 -8 27 0 q14 -3 19 9 q14 -1 18 9 q10 0 16 6 V34 q-9 5 -22 0 q-12 7 -26 0 q-14 7 -28 0 q-14 6 -28 -1 q-12 5 -22 -2 q-10 1 -18 -4 Z";
  return (
    <svg viewBox="0 0 250 36" className={className} style={style} aria-hidden="true" focusable="false">
      {tone === "colour" ? <circle cx="38" cy="19" r="9" fill={APRICOT} /> : null}
      <circle cx="38" cy="19" r="9" {...line} strokeWidth={1.1} strokeDasharray={tone === "line" ? "2 3" : undefined} />
      <path d={canopy} {...line} fill={tone === "colour" ? PARK : PAPER} />
      <path d="M134 30 q5 -6 12 -3 M160 24 q6 -6 13 -2 M190 22 q6 -6 13 -1 M214 30 q5 -5 11 -2" {...line} strokeWidth={1} />
    </svg>
  );
}

/** A slab block with corridor lines, down the left edge. */
export function BlockArt({ tone, className }: { tone: Tone; className?: string }) {
  const floors = [38, 52, 66, 80, 94, 108, 122, 136, 150, 164];
  return (
    <svg viewBox="0 0 34 182" className={className} aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMax meet">
      {tone === "colour" ? <path d="M6 24 h22 v158 h-22 Z" fill={APRICOT} /> : null}
      {tone === "colour" ? <path d="M12 16 h10 v8 h-10 Z" fill={PAPER} /> : null}
      <path d="M6 182 V24 h22 V182" {...line} />
      <path d="M12 24 v-8 h10 v8" {...line} strokeWidth={1.1} />
      {floors.map((y) => <path key={y} d={`M6 ${y} h22`} {...line} strokeWidth={1} />)}
      {floors.map((y) => <path key={`d${y}`} d={`M11 ${y + 4} v6 M17 ${y + 4} v6 M23 ${y + 4} v6`} {...line} strokeWidth={0.9} />)}
    </svg>
  );
}

/** The rain tree's trunk, down the right edge, meeting the canopy above. */
export function TrunkArt({ tone, className }: { tone: Tone; className?: string }) {
  return (
    <svg viewBox="0 0 34 182" className={className} aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMax meet">
      {tone === "colour" ? <path d="M13 0 C10 44 19 96 11 182 H25 C29 104 22 52 27 0 Z" fill={APRICOT} /> : null}
      <path d="M13 0 C10 44 19 96 11 182 M27 0 C22 52 29 104 25 182" {...line} />
      <path d="M34 0 H10 q-9 7 -3 16 q7 9 16 3 q6 5 11 -1 Z" {...line} fill={tone === "colour" ? PARK : PAPER} />
      <path d="M17 60 q3 10 0 22 M20 110 q-3 12 0 26" {...line} strokeWidth={1} />
    </svg>
  );
}

/** Along the foot of the card: a pond with reeds, a covered walkway and void-deck pillars. */
export function GroundArt({ tone, className }: { tone: Tone; className?: string }) {
  return (
    <svg viewBox="0 0 250 36" className={className} aria-hidden="true" focusable="false">
      {tone === "colour" ? <path d="M0 26 H250 V36 H0 Z" fill={PARK} /> : null}
      {tone === "colour" ? <ellipse cx="40" cy="24" rx="29" ry="8" fill={WATER} /> : null}
      <ellipse cx="40" cy="24" rx="29" ry="8" {...line} />
      <path d="M26 24 q6 -3 12 0 M44 26 q6 -3 12 0" {...line} strokeWidth={1} />
      <path d="M13 24 V8 M19 25 V12 M62 24 V10" {...line} />
      <path d="M11.5 6 h3 v5 h-3 Z M17.5 10 h3 v5 h-3 Z M60.5 8 h3 v5 h-3 Z" fill={INK} />
      {tone === "colour" ? <path d="M86 8 H180 V13 H86 Z" fill={APRICOT} /> : null}
      <path d="M86 8 H180 V13 H86 Z" {...line} />
      <path d="M93 13 V30 M113 13 V30 M133 13 V30 M153 13 V30 M173 13 V30 M82 30 H184" {...line} />
      {tone === "colour" ? <path d="M194 5 H246 V11 H194 Z M199 11 h7 v19 h-7 Z M216 11 h7 v19 h-7 Z M233 11 h7 v19 h-7 Z" fill={PAPER} /> : null}
      <path d="M194 5 H246 V11 H194 Z" {...line} />
      <path d="M199 11 v19 M206 11 v19 M216 11 v19 M223 11 v19 M233 11 v19 M240 11 v19 M192 30 H248" {...line} />
    </svg>
  );
}

/**
 * The round first-hello mark: a date ring with "Yishun" lettered around it and three wavy cancel lines.
 * Purely decorative; the date is always written out in text next to the card.
 */
export function StampMark({ date, className }: { date: string; className?: string }) {
  const id = `fb-arc-${date.replace(/[^a-z0-9]/gi, "") || "x"}`;
  return (
    <svg viewBox="0 0 112 76" className={className} aria-hidden="true" focusable="false">
      <defs>
        <path id={`${id}-t`} d="M48 38 a26 26 0 0 1 52 0" />
        <path id={`${id}-b`} d="M45 38 a29 29 0 0 0 58 0" />
      </defs>
      <g fill="none" stroke={TERRACOTTA} strokeLinecap="round">
        <path d="M2 27 q6 -6 12 0 t12 0 t12 0 M0 38 q6 -6 12 0 t12 0 t12 0 M2 49 q6 -6 12 0 t12 0 t12 0" strokeWidth={1.8} />
        <circle cx="74" cy="38" r="35" fill={PAPER} fillOpacity={0.9} strokeWidth={2.2} />
        <circle cx="74" cy="38" r="19.5" strokeWidth={1.3} />
      </g>
      <g fill={TERRACOTTA} fontFamily="inherit" fontWeight={700} textAnchor="middle">
        <text fontSize="8.4" letterSpacing="2.2"><textPath href={`#${id}-t`} startOffset="50%">YISHUN</textPath></text>
        <text fontSize="6.4" letterSpacing="1.6"><textPath href={`#${id}-b`} startOffset="50%">FIRST HELLO</textPath></text>
        <text x="74" y="41.5" fontSize="9.4">{date || "RANEW"}</text>
      </g>
    </svg>
  );
}

/** For a card that began with help from a distance: a plain lettered tag, never the round stamp. */
export function IntroducedMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 112 40" className={className} aria-hidden="true" focusable="false">
      <rect x="3" y="5" width="106" height="30" rx="6" fill={PAPER} fillOpacity={0.92} stroke={INK} strokeWidth={1.6} />
      <rect x="7" y="9" width="98" height="22" rx="3.5" fill="none" stroke={INK} strokeWidth={0.8} strokeDasharray="2 2.6" />
      <text x="56" y="24.4" textAnchor="middle" fontSize="10.4" fontWeight={700} letterSpacing="1.5" fill={INK} fontFamily="inherit">INTRODUCED</text>
    </svg>
  );
}

/**
 * The shared weekly postcard: the same picture for every member of the neighbourhood.
 * `small` leaves the week off the drawing (it would be too small to read); the caller writes it underneath.
 */
export function PostcardArt({ label, className, small = false, place = "Yishun" }: { label: string; className?: string; small?: boolean; place?: string }) {
  return (
    <svg viewBox="0 0 300 180" className={className} role="img" aria-label={label}>
      <rect x="1" y="1" width="298" height="178" rx="10" fill={PAPER} stroke={INK} strokeWidth={1.6} />
      <rect x="9" y="9" width="282" height="118" rx="5" fill={WATER} fillOpacity={0.55} />
      <circle cx="238" cy="36" r="13" fill={APRICOT} stroke={INK} strokeWidth={1.3} />
      {/* blocks */}
      <path d="M28 121 V52 h34 V121 Z M70 121 V70 h30 V121 Z" fill={APRICOT} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <path d="M28 64 h34 M28 76 h34 M28 88 h34 M28 100 h34 M28 112 h34 M70 82 h30 M70 94 h30 M70 106 h30" stroke={INK} strokeWidth={1} />
      <path d="M38 52 v-7 h12 v7" fill={PAPER} stroke={INK} strokeWidth={1.2} />
      {/* rain tree */}
      <path d="M118 78 q4 -20 26 -18 q8 -16 30 -10 q16 -10 32 2 q18 0 20 16 q14 4 10 18 q-10 10 -26 4 q-14 10 -30 2 q-16 8 -30 -2 q-18 6 -28 -6 q-8 -2 -4 -6 Z" fill={PARK} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <path d="M172 96 C170 106 175 113 171 121 H185 C182 113 186 106 184 96" fill={APRICOT} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      {/* ground, pond, walkway */}
      <path d="M9 121 H291 V127 H9 Z" fill={PARK} />
      <path d="M9 121 H291" stroke={INK} strokeWidth={1.2} />
      <ellipse cx="246" cy="118" rx="30" ry="7" fill={WATER} stroke={INK} strokeWidth={1.3} />
      <path d="M222 118 V102 M228 119 V106 M270 118 V104" stroke={INK} strokeWidth={1.3} strokeLinecap="round" />
      <path d="M220.5 100 h3 v5 h-3 Z M226.5 104 h3 v5 h-3 Z M268.5 102 h3 v5 h-3 Z" fill={INK} />
      <path d="M104 100 H160 V105 H104 Z" fill={PAPER} stroke={INK} strokeWidth={1.3} />
      <path d="M110 105 V121 M126 105 V121 M142 105 V121 M156 105 V121" stroke={INK} strokeWidth={1.3} />
      {/* message side */}
      <text x="18" y={small ? 160 : 150} fontSize={small ? 22 : 17} fontWeight={700} fill={INK} fontFamily="inherit">{place} together</text>
      {small ? null : <text x="18" y="168" fontSize="13" fill={INK} fontFamily="inherit">{label}</text>}
      <g fill="none" stroke={TERRACOTTA} strokeWidth={1.6} strokeLinecap="round">
        <circle cx="262" cy="152" r="15" />
        <path d="M222 146 q5 -5 10 0 t10 0 M222 154 q5 -5 10 0 t10 0 M222 162 q5 -5 10 0 t10 0" />
      </g>
    </svg>
  );
}
