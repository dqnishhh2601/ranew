"use client";
// The Yishun map: a small local vector drawing (public/map/yishun.json, built from OpenStreetMap) with cat
// faces placed at the predetermined centre of the broad zone each was last seen in. There is no GPS request,
// no user dot, no tile server and no WebGL — it works offline once loaded and cannot leak a precise position,
// because the page never receives one.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LocateFixed, Minus, Plus } from "lucide-react";
import type { HomeCat } from "@/lib/home";
import { MAP_H, MAP_W } from "@/lib/map/projection";
import { clampView, fitZones, reveal, toScreen, zoomAt, type Size, type View, type ZoneGroup } from "@/lib/map/view";
import { CatPortrait } from "../CatPortrait";
import { cx } from "../ui";
import { Block, Lamp, Shelter, Shrub, Tree } from "../art/scenery";

interface Geo {
  attribution: string;
  layers: Record<string, string>;
  labels: { t: string; x: number; y: number; a: number; kind: string; rank: number }[];
  /** Illustration only: where tree canopies are drawn, as x, y, radius triples (scripts/map/decorate.ts). */
  deco?: { trees: number[]; /** Large drawings as kind (0 blocks, 1 shelter), x, y triples. */ scenes?: number[] };
}

let geoPromise: Promise<Geo> | null = null;
function loadGeo(): Promise<Geo> {
  geoPromise ??= fetch("/map/yishun.json").then((r) => {
    if (!r.ok) throw new Error("map");
    return r.json() as Promise<Geo>;
  });
  geoPromise.catch(() => { geoPromise = null; });
  return geoPromise;
}

const VIEW_KEY = "ranew.map.view.v1";

const LAND = "#a9d67f";

function circles(trees: number[], dx: number, dy: number, k: number): string {
  let d = "";
  for (let i = 0; i < trees.length; i += 3) {
    const r = trees[i + 2] * k, x = trees[i] + dx, y = trees[i + 1] + dy;
    d += `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(2 * r).toFixed(1)} 0a${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(-2 * r).toFixed(1)} 0`;
  }
  return d;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** An illustrated Yishun: real roads, parks and water, drawn with lawn, rain trees and cream paths. While the whole
 *  town is in view the roads are drawn as broad paths, the smallest streets and the building outlines are left out
 *  and the canopies are larger, so it reads as a drawing of a neighbourhood and not as a street plan; closer in,
 *  the real outlines take over. `k` is the zoom, rounded, so this redraws on a zoom step and never on a pan. */
const Geography = memo(function Geography({ geo, k }: { geo: Geo; k: number }) {
  const L = geo.layers;
  const road = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  const trees = geo.deco?.trees;
  const grow = Math.round(Math.max(1, Math.min(1.9, 1.05 / k)) * 5) / 5;
  const canopy = useMemo(() => (trees?.length ? [circles(trees, 1.8 * grow, 2.6 * grow, grow), circles(trees, 0, 0, grow), circles(trees, -1.6 * grow, -1.8 * grow, 0.62 * grow), circles(trees, -2.4 * grow, -2.8 * grow, 0.3 * grow)] : null), [trees, grow]);
  const px = (n: number, least: number) => Math.max(least, n / k); // at least `n` screen pixels wide
  const outlines = clamp01((k - 1.5) / 0.5), lanes = clamp01((k - 0.8) / 0.3) * 0.75;
  return (
    <>
      <path d={L.green} fill="#7cc05c" />
      <path d={L.wood} fill="#4f9e4a" />
      <path d={L.water} fill="#2f9d9e" />
      <path d={L.water} fill="none" stroke="#8fd8d2" strokeWidth={px(2.2, 2.4)} strokeLinejoin="round" opacity={0.9} />
      <path d={L.stream} {...road} stroke="#2f9d9e" strokeWidth={px(2.4, 3)} />
      {lanes ? <path d={L.minor} {...road} stroke="#f6eccb" strokeWidth={1.8} opacity={lanes} /> : null}
      <path d={L.mid} {...road} stroke="#c9b27c" strokeWidth={px(3.6, 4.8)} />
      <path d={L.mid} {...road} stroke="#fbf1d0" strokeWidth={px(2.6, 3.4)} />
      <path d={L.major} {...road} stroke="#cfb679" strokeWidth={px(6.4, 6.6)} />
      <path d={L.major} {...road} stroke="#fff5d6" strokeWidth={px(4.8, 4.8)} />
      <path d={L.motorway} {...road} stroke="#e7b872" strokeWidth={px(6.6, 7)} />
      <path d={L.motorway} {...road} stroke="#ffe2ad" strokeWidth={px(4.6, 4.6)} />
      <path d={L.rail} fill="none" stroke="#4d6b63" strokeWidth={px(1.4, 1.8)} strokeDasharray="7 5" />
      {outlines ? (
        <g opacity={outlines}>
          {/* blocks: a shaded side, then the roof, so they stand up from the lawn */}
          <path d={L.building} fill="#c98f67" transform="translate(1.6 2.2)" />
          <path d={L.building} fill="#fdf0d5" />
        </g>
      ) : null}
      {canopy ? (
        <>
          <path d={canopy[0]} fill="#1c5f38" opacity={0.55} />
          <path d={canopy[1]} fill="#2f8a4a" />
          <path d={canopy[2]} fill="#5cb35a" />
          <path d={canopy[3]} fill="#93d477" />
        </>
      ) : null}
    </>
  );
});

/** The large drawings: clusters of slab blocks where the town is most built up and shelters by the water
 *  (positions from scripts/map/decorate.ts). They keep about the same size on screen while the town is in view and
 *  fade out once the map is close enough for the real outlines to read. They mark kinds of place, not addresses:
 *  none carries a number or a name, and none is placed from anything known about a cat. */
const Scenes = memo(function Scenes({ scenes, k }: { scenes: number[]; k: number }) {
  const fade = clamp01((2.1 - k) / 0.5);
  if (!fade) return null;
  const s = Math.min(1.5, 0.58 / k);
  const out: React.ReactNode[] = [];
  for (let i = 0; i < scenes.length; i += 3) {
    const n = i / 3, v = n % 4;
    out.push(
      <g key={i} transform={`translate(${scenes[i + 1]} ${scenes[i + 2]}) scale(${s})`}>
        <ellipse cx="0" cy="6" rx={scenes[i] ? 76 : 92} ry="13" fill="#1c5f38" opacity="0.28" />
        {scenes[i] === 1 ? (
          <>
            <Tree x={-98} y={-62} s={0.95} tone={2} />
            <Shelter x={-45} y={2} bays={3} />
            <Lamp x={52} y={4} s={0.9} />
            <Tree x={56} y={-58} s={0.85} tone={v === 1 ? 1 : 0} />
            <Shrub x={-64} y={-10} s={0.8} />
          </>
        ) : v === 0 ? (
          <>
            <Tree x={-104} y={-66} s={0.9} tone={1} />
            <Block x={-6} y={-8} s={0.9} floors={9} tint={1} />
            <Block x={-72} y={4} floors={12} />
            <Tree x={44} y={-50} s={0.9} />
            <Shrub x={-30} y={-8} s={0.8} />
          </>
        ) : v === 1 ? (
          <>
            <Block x={-78} y={-10} s={0.9} floors={8} />
            <Tree x={-112} y={-52} s={0.8} tone={2} />
            <Block x={-18} y={4} floors={11} tint={1} />
            <Tree x={54} y={-62} s={0.95} tone={1} />
          </>
        ) : v === 2 ? (
          <>
            <Tree x={30} y={-84} s={1.05} />
            <Block x={-88} y={-6} s={0.85} floors={10} tint={1} />
            <Block x={-28} y={6} s={0.95} floors={7} />
            <Tree x={-124} y={-48} s={0.75} tone={1} />
            <Shrub x={46} y={-10} s={0.9} />
          </>
        ) : (
          <>
            <Block x={-40} y={-12} s={0.85} floors={13} />
            <Tree x={-96} y={-60} s={0.95} tone={2} />
            <Block x={-92} y={6} s={0.8} floors={6} tint={1} />
            <Tree x={36} y={-56} s={0.9} tone={1} />
          </>
        )}
      </g>,
    );
  }
  return <g opacity={fade}>{out}</g>;
});

/** How far a pin reaches above and below the point it stands on (photo, name plate, tip). */
const PIN = { above: 122, below: 14 };

export function YishunMap({ groups, selectedId, selectedZoneId, onSelectCat, onOpenZone, onOpenList, compact = false, insets = { top: 0, bottom: 0 } }: {
  groups: ZoneGroup[];
  selectedId: string | null;
  /** Zone to keep in view: the selected cat's, or an opened cluster's. */
  selectedZoneId: string | null;
  onSelectCat: (id: string) => void;
  onOpenZone: (zoneId: string) => void;
  onOpenList: () => void;
  /** A sheet is open: on short phones the zoom buttons step aside (pinch, drag and the arrow keys still work). */
  compact?: boolean;
  /** Screen space at the top and bottom of the map that floating panels cover. */
  /** How much of the map the floating header and panel cover. `side`: they sit beside the map instead, and cover nothing. */
  insets?: { top: number; bottom: number; side?: boolean };
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [failed, setFailed] = useState(false);
  const zones = useMemo(() => groups.map((g) => g.zone), [groups]);
  const zonesRef = useRef(zones);
  /** True while the view is the automatic "all cats" fit; any pan or zoom by the person turns it off. */
  const auto = useRef(true);
  useEffect(() => { zonesRef.current = zones; }, [zones]);
  // clear of: the caption under the header, a pin's own height, the attribution above the tray, half a pin at each side
  const side = !!insets.side;
  const pad = useMemo(() => ({ top: insets.top + (side ? 6 : 44) + PIN.above, bottom: insets.bottom + PIN.below + (side ? 6 : 26), left: 60, right: 66 }), [insets.top, insets.bottom, side]);
  const padRef = useRef(pad);
  useEffect(() => { padRef.current = pad; }, [pad]);

  useEffect(() => {
    let live = true;
    loadGeo().then((g) => { if (live) setGeo(g); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);

  // Measure the viewport; the first measurement restores the last view or fits the zones that have cats.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const next = { w: el.clientWidth, h: el.clientHeight };
      setSize((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (size.w < 2 || size.h < 2) return;
    setView((prev) => {
      if (!prev) {
        try {
          const saved = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? "null") as View | null;
          if (saved && [saved.k, saved.x, saved.y].every(Number.isFinite)) { auto.current = false; return clampView(saved, size); }
        } catch { /* no saved view */ }
      }
      // Until someone moves the map themselves it keeps every cat in view, also when the sheet changes its height.
      return auto.current || !prev ? fitZones(zonesRef.current, size, pad) : clampView(prev, size);
    });
  }, [size, pad]);

  // Keep the selected zone comfortably in view (after a selection, or when the sheet changes the map's height).
  useEffect(() => {
    if (!selectedZoneId || size.w < 2) return;
    const z = zonesRef.current.find((zone) => zone.id === selectedZoneId);
    if (z) setView((v) => (v ? reveal(v, size, z, { x: 60, top: pad.top, bottom: pad.bottom }, PIN) : v));
  }, [selectedZoneId, size, pad]);

  const sizeRef = useRef(size);
  useEffect(() => { sizeRef.current = size; }, [size]);

  const save = useCallback((v: View) => {
    try { sessionStorage.setItem(VIEW_KEY, JSON.stringify(v)); } catch { /* private mode */ }
  }, []);
  const change = useCallback((fn: (v: View, s: Size) => View, fit = false) => {
    auto.current = fit;
    if (fit) { try { sessionStorage.removeItem(VIEW_KEY); } catch { /* private mode */ } }
    setView((v) => {
      if (!v) return v;
      const next = fn(v, sizeRef.current);
      if (!fit) save(next);
      return next;
    });
  }, [save]);

  // Pointer gestures: one finger pans, two fingers pinch. Nothing here is required — every action also has a button.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(0);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) dragged.current = 0;
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const prev = pointers.current.get(e.pointerId);
      if (!prev) return;
      const all = pointers.current;
      if (all.size === 1) {
        const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        dragged.current += Math.abs(dx) + Math.abs(dy);
        if (dragged.current > 6) change((v, s) => clampView({ k: v.k, x: v.x - dx / v.k, y: v.y - dy / v.k }, s));
      } else if (all.size === 2) {
        const other = [...all.entries()].find(([id]) => id !== e.pointerId)![1];
        const before = Math.hypot(prev.x - other.x, prev.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        const rect = box.current!.getBoundingClientRect();
        const mid = { left: (e.clientX + other.x) / 2 - rect.left, top: (e.clientY + other.y) / 2 - rect.top };
        dragged.current += 10;
        if (before > 0) change((v, s) => zoomAt(v, s, after / before, mid));
      }
      all.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => { pointers.current.delete(e.pointerId); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [change]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      change((v, s) => zoomAt(v, s, e.deltaY < 0 ? 1.15 : 1 / 1.15, { left: e.clientX - rect.left, top: e.clientY - rect.top }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [change]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const step = 60;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      change((v, s) => clampView({ k: v.k, x: v.x + dx / v.k, y: v.y + dy / v.k }, s));
    } else if (e.key === "+" || e.key === "=") change((v, s) => zoomAt(v, s, 1.3));
    else if (e.key === "-") change((v, s) => zoomAt(v, s, 1 / 1.3));
  };
  // A drag that ends on a marker must not also select it.
  const swallowAfterDrag = (e: React.MouseEvent) => {
    if (dragged.current > 6) { e.preventDefault(); e.stopPropagation(); dragged.current = 0; }
  };

  const ready = !!view && size.w > 1;
  const markers = ready ? groups.map((g) => ({ g, at: toScreen(g.zone, view, size) })) : [];
  const labels = ready && geo
    ? geo.labels
        .filter((l) => l.kind !== "road" && (l.rank === 1 || view.k > 0.62))
        .map((l) => ({ l, at: toScreen(l, view, size) }))
        .filter(({ at }) => at.left > 24 && at.left < size.w - 24 && at.top > insets.top + 8 && at.top < size.h - insets.bottom - 8)
        .filter(({ at }) => !markers.some((m) => Math.abs(m.at.left - at.left) < 78 && at.top > m.at.top - PIN.above - 10 && at.top < m.at.top + 22))
    : [];

  return (
    <div
      ref={box}
      role="group"
      aria-label="Map of Yishun. Cats are shown in the broad area where each was last seen, never at an exact spot. Arrow keys move the map."
      tabIndex={0}
      onPointerDown={onPointerDown}
      onClickCapture={swallowAfterDrag}
      onKeyDown={onKeyDown}
      data-testid="yishun-map"
      data-scroll-x
      className="relative h-full w-full touch-none select-none overflow-hidden bg-[#a9d67f]"
    >
      {ready && geo ? (
        <svg width={size.w} height={size.h} aria-hidden="true" className="absolute inset-0 block" data-testid="map-geography">
          <g transform={`translate(${size.w / 2 - view.x * view.k} ${size.h / 2 - view.y * view.k}) scale(${view.k})`}>
            <rect x={-600} y={-600} width={MAP_W + 1200} height={MAP_H + 1200} fill={LAND} />
            <Geography geo={geo} k={Math.round(view.k * 10) / 10} />
            {geo.deco?.scenes ? <Scenes scenes={geo.deco.scenes} k={Math.round(view.k * 10) / 10} /> : null}
          </g>
        </svg>
      ) : null}

      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {labels.map(({ l, at }) => (
          <span key={`${l.t}-${l.x}`} className={cx("map-label absolute whitespace-nowrap text-[0.6875rem] leading-none text-[#1d4a3c]", l.kind === "road" ? "" : "font-bold")}
            style={{ left: at.left, top: at.top, transform: `translate(-50%, -50%) rotate(${l.a}deg)` }}>
            {l.t}
          </span>
        ))}
      </div>

      {failed ? (
        <div className="absolute inset-x-3 z-30 rounded-2xl border border-line bg-paper p-3 text-[0.95rem] text-ink" style={{ top: insets.top + 52 }} role="status">
          The street drawing didn&apos;t load. Cats and areas still work here, and everything is in the list.
          <button type="button" onClick={onOpenList} className="mt-1 block min-h-12 font-semibold text-terracotta underline underline-offset-4">Open the list</button>
        </div>
      ) : null}

      {/* the petrol frame closes in at the edges, so the floating controls sit on something dark */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 shadow-[inset_0_0_5rem_0.5rem_rgb(13_43_43/0.5)]" />
      <ul className="pointer-events-none absolute inset-0" aria-label="Cats on the map">
        {markers.map(({ g, at }) => (
          /* A pin further south is drawn in front of one further north, as on a table of standing figures: where
             two overlap, it is the label of the one behind that is covered, and both photographs can still be tapped. */
          <li key={g.zone.id} className="absolute" style={{ left: at.left, top: at.top, zIndex: selectedZoneId === g.zone.id || g.cats.some((c) => c.id === selectedId) ? 40 : 10 + Math.max(0, Math.min(20, Math.round(at.top / 40))) }}>
            {g.cats.length === 1
              ? <CatMarker cat={g.cats[0]} zoneName={g.zone.name} selected={g.cats[0].id === selectedId} onSelect={onSelectCat} />
              : <ClusterMarker group={g} selectedId={selectedId} open={selectedZoneId === g.zone.id} onOpen={onOpenZone} />}
          </li>
        ))}
      </ul>

      <p className="pointer-events-none absolute left-3 z-20 rounded-full bg-ivory/95 px-3 py-1 text-sm font-semibold text-petrol-900 shadow-[0_1px_3px_rgb(0_0_0/0.3)]" style={{ top: insets.top + 8 }} data-testid="map-caption">
        Last seen · Approximate areas
      </p>
      <div className={cx("absolute right-3 z-20 flex flex-col overflow-hidden rounded-2xl border border-petrol-500 bg-petrol-900/95 text-ivory shadow-[var(--shadow-float)]", compact && "short:hidden")} style={{ top: insets.top + 8 }}>
        <button type="button" aria-label="Zoom in" onClick={() => change((v, s) => zoomAt(v, s, 1.4))} className="flex size-12 items-center justify-center hover:bg-petrol-800"><Plus className="size-5" aria-hidden="true" /></button>
        <button type="button" aria-label="Zoom out" onClick={() => change((v, s) => zoomAt(v, s, 1 / 1.4))} className="flex size-12 items-center justify-center border-t border-petrol-700 hover:bg-petrol-800"><Minus className="size-5" aria-hidden="true" /></button>
        <button type="button" aria-label="Show all cats on the map" onClick={() => change((_v, s) => fitZones(zonesRef.current, s, padRef.current), true)} className="flex size-12 items-center justify-center border-t border-petrol-700 hover:bg-petrol-800"><LocateFixed className="size-5" aria-hidden="true" /></button>
      </div>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" aria-label="Map data © OpenStreetMap contributors (opens the licence page)"
        className="absolute left-3 z-20 rounded-full bg-ivory/90 px-2 py-0.5 text-xs font-medium text-petrol-900 underline-offset-2 hover:underline" style={{ bottom: insets.bottom + 6 }} data-testid="map-attribution">
        © OpenStreetMap
      </a>
    </div>
  );
}

function describe(cat: HomeCat, zoneName: string): string {
  return [
    `${cat.name}, ${zoneName}`,
    cat.seen ? `${cat.seen.text} (${cat.seen.abs})` : "No sighting yet",
    cat.needsHelp && cat.reason ? `Needs a check: ${cat.reason}` : null,
    cat.met ? "In your collection" : null,
  ].filter(Boolean).join(". ");
}

function AttentionBadge({ count }: { count?: number }) {
  return (
    <span className="absolute -right-1 -top-1 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#d92d20] px-1 text-sm font-bold leading-none text-white ring-2 ring-white" aria-hidden="true">
      !{count && count > 1 ? count : ""}
    </span>
  );
}

/** A small ink stamp on a face the viewer has already met. Decorative: the button's name says it in words. */
function MetStamp() {
  return (
    <svg viewBox="0 0 24 24" className="absolute -bottom-0.5 -left-1 z-10 size-6 -rotate-12" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="11" fill="#fdf6e4" />
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="#c2410c" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="6.2" fill="none" stroke="#c2410c" strokeWidth="0.9" strokeDasharray="1.6 1.4" />
      <path d="M8.6 12.2l2.3 2.3 4.5-4.8" fill="none" stroke="#c2410c" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const RIM = {
  plain: "shadow-[0_0_0_3px_#fdf6e4,0_0_0_6px_#e9b44c,0_8px_16px_rgb(3_20_20/0.45)]",
  selected: "shadow-[0_0_0_3px_#fdf6e4,0_0_0_7px_#f47a1f,0_10px_20px_rgb(3_20_20/0.5)]",
  help: "shadow-[0_0_0_3px_#fdf6e4,0_0_0_5.5px_#d92d20,0_8px_16px_rgb(3_20_20/0.45)]",
};

function Tip({ fill }: { fill: string }) {
  return <svg viewBox="0 0 20 12" className="-mt-px h-3 w-5" aria-hidden="true" focusable="false"><path d="M1 0h18L10 12Z" fill={fill} /></svg>;
}

/** A photo pin standing on the centre of a broad area: the face, a name plate, and a short tip. */
function CatMarker({ cat, zoneName, selected, onSelect }: { cat: HomeCat; zoneName: string; selected: boolean; onSelect: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onSelect(cat.id)} aria-pressed={selected} aria-label={describe(cat, zoneName)} data-testid={`marker-${cat.name}`}
      data-needs-help={cat.needsHelp ? "1" : "0"} data-met={cat.met ? "1" : "0"}
      className={cx("group pointer-events-auto absolute flex -translate-x-1/2 -translate-y-full flex-col items-center rounded-[2rem] px-1.5 pt-2", selected ? "z-40" : "z-10")}>
      <span className={cx("relative block rounded-full transition-[width,height] duration-150", selected ? "size-[5.25rem] max-[350px]:size-[4.25rem]" : "size-[4.5rem] max-[350px]:size-[3.5rem]",
        selected ? RIM.selected : cat.needsHelp ? RIM.help : RIM.plain)}>
        <CatPortrait eager photoId={cat.photoId} name={cat.name} alt="" className="size-full rounded-full" />
        {cat.needsHelp ? <AttentionBadge /> : null}
        {cat.met ? <MetStamp /> : null}
      </span>
      <span className={cx("relative z-10 -mt-2.5 max-w-32 truncate rounded-full px-3 py-0.5 font-display text-base font-semibold leading-snug shadow-[0_1px_3px_rgb(0_0_0/0.35)] max-[350px]:px-2 max-[350px]:text-sm",
        selected ? "bg-ivory text-petrol-900 ring-[3px] ring-tangerine" : "bg-ivory text-petrol-900 ring-1 ring-gold")}>
        {cat.name}
      </span>
      <Tip fill={selected ? "#e8630a" : cat.needsHelp ? "#d92d20" : "#e9b44c"} />
    </button>
  );
}

function ClusterMarker({ group, selectedId, open, onOpen }: { group: ZoneGroup; selectedId: string | null; open: boolean; onOpen: (zoneId: string) => void }) {
  const chosen = group.cats.find((c) => c.id === selectedId);
  const faces = [...(chosen ? [chosen] : []), ...group.cats.filter((c) => c !== chosen)].slice(0, 3);
  const active = open || !!chosen;
  // One spoken sentence that contains the visible words (the count and the area name). It is the button's own
  // text rather than an aria-label, and the visual pieces are hidden from assistive technology, so the name is
  // exactly this sentence with nothing doubled.
  const label = `${group.cats.length} cats last seen around ${group.zone.name}` +
    (group.attention ? `, ${group.attention} need${group.attention === 1 ? "s" : ""} a check` : "") + ". Show them";
  return (
    <button type="button" onClick={() => onOpen(group.zone.id)} aria-expanded={open} data-testid={`cluster-${group.zone.name}`}
      data-count={group.cats.length} data-attention={group.attention}
      className={cx("pointer-events-auto absolute flex -translate-x-1/2 -translate-y-full flex-col items-center rounded-[2rem] px-1.5 pt-2", active ? "z-40" : "z-10")}>
      <span className="relative flex">
        {faces.map((c, i) => (
          <span key={c.id} className={cx("relative block size-[3.75rem] rounded-full max-[350px]:size-[3.25rem]", i > 0 && "-ml-7", active && i === 0 ? RIM.selected : RIM.plain)} style={{ zIndex: 3 - i }}>
            <CatPortrait eager photoId={c.photoId} name={c.name} alt="" className="size-full rounded-full" />
          </span>
        ))}
        <span aria-hidden="true" className="absolute -bottom-1 -right-2.5 z-[4] flex h-7 min-w-7 items-center justify-center rounded-full bg-petrol-900 px-1.5 text-base font-bold leading-none text-ivory ring-2 ring-ivory tabular">
          {group.cats.length}
        </span>
        {group.attention ? <AttentionBadge count={group.attention} /> : null}
      </span>
      <span aria-hidden="true" className={cx("relative z-10 -mt-2 max-w-36 truncate rounded-full px-3 py-0.5 font-display text-base font-semibold leading-snug shadow-[0_1px_3px_rgb(0_0_0/0.35)] max-[350px]:px-2 max-[350px]:text-sm",
        active ? "bg-ivory text-petrol-900 ring-[3px] ring-tangerine" : "bg-ivory text-petrol-900 ring-1 ring-gold")}>
        {group.zone.name}
      </span>
      <Tip fill={active ? "#e8630a" : "#e9b44c"} />
      <span className="sr-only">{label}</span>
    </button>
  );
}
