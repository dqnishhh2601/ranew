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

interface Geo {
  attribution: string;
  layers: Record<string, string>;
  labels: { t: string; x: number; y: number; a: number; kind: string; rank: number }[];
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

/** Streets, blocks, parks and water. Drawn once; panning and zooming only change the group's transform. */
const Geography = memo(function Geography({ geo }: { geo: Geo }) {
  const L = geo.layers;
  const road = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <>
      <path d={L.wood} fill="#bcd6ae" />
      <path d={L.green} fill="#c8ddbb" />
      <path d={L.water} fill="#bbdde4" />
      <path d={L.stream} {...road} stroke="#bbdde4" strokeWidth={2.2} />
      <path d={L.building} fill="#eadcc6" />
      <path d={L.minor} {...road} stroke="#fffdf8" strokeWidth={2.2} />
      <path d={L.mid} {...road} stroke="#fffdf8" strokeWidth={3.4} />
      <path d={L.major} {...road} stroke="#dccbb2" strokeWidth={5.6} />
      <path d={L.major} {...road} stroke="#ffffff" strokeWidth={4.2} />
      <path d={L.motorway} {...road} stroke="#f3d9b8" strokeWidth={6} />
      <path d={L.rail} fill="none" stroke="#877262" strokeWidth={1.4} strokeDasharray="6 4" />
    </>
  );
});

export function YishunMap({ groups, selectedId, selectedZoneId, onSelectCat, onOpenZone, onOpenList, compact = false }: {
  groups: ZoneGroup[];
  selectedId: string | null;
  /** Zone to keep in view: the selected cat's, or an opened cluster's. */
  selectedZoneId: string | null;
  onSelectCat: (id: string) => void;
  onOpenZone: (zoneId: string) => void;
  onOpenList: () => void;
  /** A sheet is open: on short phones the zoom buttons step aside (pinch, drag and the arrow keys still work). */
  compact?: boolean;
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
      return auto.current || !prev ? fitZones(zonesRef.current, size) : clampView(prev, size);
    });
  }, [size]);

  // Keep the selected zone comfortably in view (after a selection, or when the sheet changes the map's height).
  useEffect(() => {
    if (!selectedZoneId || size.w < 2) return;
    const z = zonesRef.current.find((zone) => zone.id === selectedZoneId);
    if (z) setView((v) => (v ? reveal(v, size, z) : v));
  }, [selectedZoneId, size]);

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
        .filter((l) => l.rank === 1 || view.k > 0.62)
        .map((l) => ({ l, at: toScreen(l, view, size) }))
        .filter(({ at }) => at.left > 24 && at.left < size.w - 24 && at.top > 44 && at.top < size.h - 12)
        .filter(({ at }) => !markers.some((m) => Math.abs(m.at.left - at.left) < 70 && Math.abs(m.at.top - at.top) < 46))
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
      className="relative h-full w-full touch-none select-none overflow-hidden bg-[#f6eedf]"
    >
      {ready && geo ? (
        <svg width={size.w} height={size.h} aria-hidden="true" className="absolute inset-0 block" data-testid="map-geography">
          <g transform={`translate(${size.w / 2 - view.x * view.k} ${size.h / 2 - view.y * view.k}) scale(${view.k})`}>
            <rect width={MAP_W} height={MAP_H} fill="#f6eedf" />
            <Geography geo={geo} />
          </g>
        </svg>
      ) : null}

      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {labels.map(({ l, at }) => (
          <span key={`${l.t}-${l.x}`} className={cx("map-label absolute whitespace-nowrap text-[0.6875rem] leading-none", l.kind === "road" ? "text-muted" : "font-semibold text-cocoa-700")}
            style={{ left: at.left, top: at.top, transform: `translate(-50%, -50%) rotate(${l.a}deg)` }}>
            {l.t}
          </span>
        ))}
      </div>

      {failed ? (
        <div className="absolute inset-x-3 top-16 z-30 rounded-xl border border-line bg-paper p-3 text-[0.95rem]" role="status">
          The street drawing didn&apos;t load. Cats and areas still work here, and everything is in the list.
          <button type="button" onClick={onOpenList} className="mt-1 block min-h-12 font-semibold text-terracotta underline underline-offset-4">Open the list</button>
        </div>
      ) : null}

      <ul className="pointer-events-none absolute inset-0" aria-label="Cats on the map">
        {markers.map(({ g, at }) => (
          <li key={g.zone.id} className="absolute" style={{ left: at.left, top: at.top }}>
            {g.cats.length === 1
              ? <CatMarker cat={g.cats[0]} zoneName={g.zone.name} selected={g.cats[0].id === selectedId} onSelect={onSelectCat} />
              : <ClusterMarker group={g} selectedId={selectedId} open={selectedZoneId === g.zone.id} onOpen={onOpenZone} />}
          </li>
        ))}
      </ul>

      <p className="pointer-events-none absolute left-3 top-3 z-30 rounded-full border border-hairline bg-paper px-3 py-1.5 text-sm font-semibold text-ink" data-testid="map-caption">
        Last seen · Approximate areas
      </p>
      <div className={cx("absolute right-3 top-3 z-30 flex flex-col overflow-hidden rounded-xl border border-line bg-paper shadow-[var(--shadow-float)]", compact && "short:hidden")}>
        <button type="button" aria-label="Zoom in" onClick={() => change((v, s) => zoomAt(v, s, 1.4))} className="flex size-12 items-center justify-center hover:bg-cream-100"><Plus className="size-5" aria-hidden="true" /></button>
        <button type="button" aria-label="Zoom out" onClick={() => change((v, s) => zoomAt(v, s, 1 / 1.4))} className="flex size-12 items-center justify-center border-t border-hairline hover:bg-cream-100"><Minus className="size-5" aria-hidden="true" /></button>
        <button type="button" aria-label="Show all cats on the map" onClick={() => change((_v, s) => fitZones(zonesRef.current, s), true)} className="flex size-12 items-center justify-center border-t border-hairline hover:bg-cream-100"><LocateFixed className="size-5" aria-hidden="true" /></button>
      </div>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" aria-label="Map data © OpenStreetMap contributors (opens the licence page)"
        className="absolute bottom-1 right-1 z-30 rounded bg-paper px-1.5 py-0.5 text-xs text-muted underline-offset-2 hover:underline" data-testid="map-attribution">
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
  ].filter(Boolean).join(". ");
}

function AttentionBadge({ count }: { count?: number }) {
  return (
    <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-urgent px-1 text-xs font-bold leading-none text-white ring-2 ring-white" aria-hidden="true">
      !{count && count > 1 ? count : ""}
    </span>
  );
}

function CatMarker({ cat, zoneName, selected, onSelect }: { cat: HomeCat; zoneName: string; selected: boolean; onSelect: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onSelect(cat.id)} aria-pressed={selected} aria-label={describe(cat, zoneName)} data-testid={`marker-${cat.name}`}
      data-needs-help={cat.needsHelp ? "1" : "0"}
      className={cx("group pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-2xl p-1", selected ? "z-40" : "z-10")}>
      <span className={cx("relative block rounded-full transition-[width,height] duration-150", selected ? "size-14" : "size-12",
        // white separation ring, then: ink for selected, red for needs help, a thin neutral edge otherwise
        selected ? "shadow-[0_0_0_3px_#fff,0_0_0_6px_#302720,0_6px_14px_rgb(48_39_32/0.35)]"
          : cat.needsHelp ? "shadow-[0_0_0_3px_#fff,0_0_0_6px_#b42318,0_4px_10px_rgb(48_39_32/0.3)]"
          : "shadow-[0_0_0_3px_#fff,0_0_0_4px_#877262,0_4px_10px_rgb(48_39_32/0.3)]")}>
        <CatPortrait eager photoId={cat.photoId} name={cat.name} alt="" className="size-full rounded-full" />
        {cat.needsHelp ? <AttentionBadge /> : null}
      </span>
      <span className={cx("mt-2 max-w-28 truncate rounded-full px-2 py-0.5 text-sm font-semibold leading-tight", selected ? "bg-ink text-paper" : "border border-hairline bg-paper text-ink")}>
        {cat.name}
      </span>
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
      className={cx("pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-2xl p-1", active ? "z-40" : "z-10")}>
      <span className="relative flex">
        {faces.map((c, i) => (
          <span key={c.id} className={cx("relative block size-11 rounded-full", i > 0 && "-ml-5",
            active && i === 0 ? "z-[3] shadow-[0_0_0_3px_#fff,0_0_0_6px_#302720]" : "shadow-[0_0_0_3px_#fff,0_0_0_4px_#877262]")} style={{ zIndex: 3 - i }}>
            <CatPortrait eager photoId={c.photoId} name={c.name} alt="" className="size-full rounded-full" />
          </span>
        ))}
        <span aria-hidden="true" className="absolute -bottom-1.5 -right-2 z-[4] flex h-6 min-w-6 items-center justify-center rounded-full bg-ink px-1.5 text-sm font-bold leading-none text-paper ring-2 ring-white tabular">
          {group.cats.length}
        </span>
        {group.attention ? <AttentionBadge count={group.attention} /> : null}
      </span>
      <span aria-hidden="true" className={cx("mt-2 max-w-32 truncate rounded-full px-2 py-0.5 text-sm font-semibold leading-tight", active ? "bg-ink text-paper" : "border border-hairline bg-paper text-ink")}>
        {group.zone.name}
      </span>
      <span className="sr-only">{label}</span>
    </button>
  );
}
