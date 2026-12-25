"use client";
// Map-first Home, "Map & Collect". The illustrated map fills the screen. Over its edges float: the place name and
// Map / List at the top; and at the bottom one row of care shortcuts and one panel, which is the viewer's
// collection tray until a cat is chosen and that cat's care sheet afterwards. The selected cat lives in the address
// (?cat=…), so the browser's Back button closes the sheet and a reload keeps the selection.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, Camera, Flag, UserRound, X } from "lucide-react";
import type { HomeCat, HomeData } from "@/lib/home";
import { groupByZone } from "@/lib/map/view";
import { CatPortrait } from "../CatPortrait";
import { cx } from "../ui";
import { YishunTogether } from "@/components/fieldbook/YishunTogether";
import { CollectCard } from "@/components/collect/CollectCard";
import { CollapsedSheet, ReasonLine, SavedBar, SelectedSheet, type Saved } from "./CatSheet";
import { YishunMap } from "./YishunMap";

export type HomeVariant = "a" | "b";

export function HomeScreen({ data, variant }: { data: HomeData; variant: HomeVariant }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const view = params.get("view") === "list" ? "list" : "map";
  const filter = params.get("filter") === "help";
  const catId = params.get("cat");
  const zoneId = params.get("zone");

  const cats = useMemo(() => (filter ? data.cats.filter((c) => c.needsHelp) : data.cats), [data.cats, filter]);
  const groups = useMemo(() => groupByZone(data.cats, data.zones, filter), [data.cats, data.zones, filter]);
  const selected = data.cats.find((c) => c.id === catId) ?? null;
  const openGroup = !selected && zoneId ? groups.find((g) => g.zone.id === zoneId) ?? null : null;
  const firstHelp = data.cats.find((c) => c.needsHelp) ?? null;
  const [saved, setSaved] = useState<Saved | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  /** How many history entries this screen has added for the open sheet (so Close can step back over them). */
  const depth = useRef(0);
  /** Set when the person has just chosen a cat or an area: the sheet's heading takes focus once it has rendered. */
  const wantFocus = useRef(false);
  const shown = selected?.id ?? openGroup?.zone.id ?? null;
  useEffect(() => {
    if (!wantFocus.current || !shown) return;
    wantFocus.current = false;
    heading.current?.focus({ preventScroll: true });
  }, [shown]);

  const go = useCallback((changes: Record<string, string | null>, mode: "push" | "replace") => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(changes)) if (v === null) next.delete(k); else next.set(k, v);
    const qs = next.toString();
    const url = qs ? `${pathname}?${qs}` : pathname;
    if (mode === "push") { depth.current++; window.history.pushState(null, "", url); }
    else window.history.replaceState(null, "", url);
  }, [pathname]);

  useEffect(() => {
    const onPop = () => { depth.current = Math.max(0, depth.current - 1); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const sheetOpen = !!(catId || zoneId);
  const selectCat = useCallback((id: string) => {
    if (!sheetOpen) opener.current = document.activeElement as HTMLElement | null;
    // The first selection adds a history entry (Back closes the sheet); moving between cats replaces it.
    go({ cat: id, zone: null }, sheetOpen ? "replace" : "push");
    wantFocus.current = true;
  }, [go, sheetOpen]);
  const openZone = useCallback((id: string) => {
    if (!sheetOpen) opener.current = document.activeElement as HTMLElement | null;
    go({ zone: id, cat: null }, sheetOpen ? "replace" : "push");
    wantFocus.current = true;
  }, [go, sheetOpen]);
  const close = useCallback(() => {
    if (depth.current > 0) window.history.back();
    else go({ cat: null, zone: null }, "replace");
    const el = opener.current;
    opener.current = null;
    if (el?.isConnected) requestAnimationFrame(() => el.focus({ preventScroll: true }));
  }, [go]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(SELECT|INPUT|TEXTAREA)$/.test(t.tagName)) return;
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen, close]);

  const step = useCallback((dir: 1 | -1) => {
    if (!cats.length) return;
    const i = cats.findIndex((c) => c.id === catId);
    selectCat(cats[(i + dir + cats.length) % cats.length].id);
  }, [cats, catId, selectCat]);

  const reportHref = data.isGuest ? "/guest?for=report" : "/report";
  const mapZone = selected?.zoneId ?? openGroup?.zone.id ?? null;
  const index = selected ? cats.findIndex((c) => c.id === selected.id) : -1;

  // The map runs under the floating header and tray, so it is told how much of itself they cover: a selected
  // pin is kept in the clear part, and "show all cats" fits into it.
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState({ top: 96, bottom: 150, side: false });
  useEffect(() => {
    const sideways = window.matchMedia("(orientation: landscape) and (max-height: 540px)");
    const measure = () => {
      // A phone on its side: the header and the panel share a column on the left and the map is the box beside it,
      // so nothing floats over the map and it has nothing to keep clear of.
      const side = sideways.matches;
      const t = side ? 0 : Math.round(top.current?.getBoundingClientRect().bottom ?? 96);
      const b = side ? 0 : Math.round(bottom.current?.offsetHeight ?? 150);
      setInsets((prev) => (prev.top === t && prev.bottom === b && prev.side === side ? prev : { top: t, bottom: b, side }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (top.current) ro.observe(top.current);
    if (bottom.current) ro.observe(bottom.current);
    sideways.addEventListener("change", measure);
    return () => { ro.disconnect(); sideways.removeEventListener("change", measure); };
  }, []);

  const panel = "pointer-events-auto rounded-[1.5rem] border border-petrol-700 bg-petrol-900/95 shadow-[var(--shadow-float)] backdrop-blur-sm";

  return (
    <div data-bleed data-testid="home" data-variant={variant}
      /* One screen: the map fills it, and everything else floats over the map's edges. The bottom bar (phones) or
         the side rail (wide screens) is outside this box. */
      className="on-petrol relative h-[calc(100dvh-var(--nav-h))] min-h-[22rem] overflow-hidden bg-petrol-900 lg:h-dvh">
      <div className="absolute inset-0 squat:left-[21.5rem]">
        {view === "map" ? (
          <YishunMap groups={groups} selectedId={selected?.id ?? null} selectedZoneId={mapZone} onSelectCat={selectCat} onOpenZone={openZone} compact={sheetOpen}
            insets={insets} onOpenList={() => go({ view: "list" }, "replace")} />
        ) : (
          <CatList cats={cats} data={data} selectedId={selected?.id ?? null} onSelect={selectCat} filter={filter} />
        )}
      </div>

      {/* top: where you are, and Map / List. A soft shade keeps the ivory title readable over the lawn. */}
      {view === "map" ? <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-petrol-950/85 via-petrol-950/35 to-transparent squat:hidden" /> : null}
      <header ref={top} className={cx("safe-top pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start gap-3 px-4 pt-3 squat:right-auto squat:w-[21.5rem] squat:pt-2", sheetOpen && "short:sr-only squat:sr-only")}>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[2.5rem] font-bold leading-none text-ivory [text-shadow:0_2px_0_rgb(7_29_30/0.55)] squat:text-[1.75rem]">{data.neighbourhood}</h1>
          <p className="mt-1.5 inline-flex squat:mt-0.5 max-w-full items-center gap-1.5 rounded-full border border-petrol-500 bg-petrol-900/90 px-2.5 py-1 text-sm font-semibold leading-tight text-ivory" data-testid="home-mode">
            <UserRound className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{data.isGuest ? "Guest · fictional demo" : data.isDemo ? "Demo data" : "Caretaker"}</span>
          </p>
        </div>
        {/* On the shortest phones the header steps aside while a sheet is open. The page title stays available to
            screen readers; the switch is removed entirely so that focus never lands on something invisible. */}
        <div role="group" aria-label="Show cats as" className={cx("pointer-events-auto flex shrink-0 rounded-full border border-petrol-500 bg-petrol-900/95 p-0.5 shadow-[var(--shadow-float)]", sheetOpen && "short:hidden")}>
          {(["map", "list"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => go({ view: v === "list" ? "list" : null }, "replace")}
              className={cx("min-h-12 min-w-14 rounded-full px-3.5 text-base font-semibold", view === v ? "bg-ivory text-petrol-900" : "text-ivory hover:bg-petrol-800")}>
              {v === "map" ? "Map" : "List"}
            </button>
          ))}
        </div>
      </header>

      {/* bottom: one row of care shortcuts, then either the collection tray or the chosen cat */}
      <div ref={bottom} className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col gap-2 px-3 pb-3 squat:right-auto squat:w-[21.5rem] squat:pb-2 lg:left-auto lg:w-[26rem] lg:pb-4 lg:pr-4">
        {/* Sized by the screen as well as by the text (min of a rem and a vw value): with very large text on a phone
            these grow by about a third and stop, so the shortcuts and the tray cannot grow over the pins. They never
            go under 48 px tall, and they still wrap if they must. */}
        <div className={cx("flex flex-wrap items-end justify-between gap-2", sheetOpen && "short:hidden squat:hidden", view === "list" && "hidden")}>
          <button type="button" aria-pressed={filter} disabled={data.needsHelp === 0 && !filter}
            onClick={() => go({ filter: filter ? null : "help", ...(selected && !selected.needsHelp ? { cat: null } : {}) }, "replace")}
            data-testid="needs-help-filter"
            className={cx("pointer-events-auto flex min-h-[max(48px,min(3rem,14vw))] items-center gap-2 rounded-full border px-[min(1rem,4vw)] text-[min(1rem,5vw)] font-semibold shadow-[var(--shadow-float)] disabled:opacity-80 lg:min-h-12 lg:px-4 lg:text-base",
              filter ? "border-ivory bg-ivory text-petrol-900" : "border-petrol-500 bg-petrol-900/95 text-ivory")}>
            <AlertCircle className={cx("size-[1.25em]", filter ? "text-[#b42318]" : "text-urgent")} aria-hidden="true" />
            <span>Needs help</span>
            <span className={cx("tabular flex h-[1.5em] min-w-[1.5em] items-center justify-center rounded-full px-[0.375em] text-[0.875em]", filter ? "bg-petrol-900 text-ivory" : "bg-ivory text-petrol-900")} data-testid="needs-help-count">{data.needsHelp}</span>
            {filter ? <X className="size-4" aria-hidden="true" /> : null}
          </button>
          <Link href={reportHref} data-testid="home-report"
            className="pointer-events-auto flex min-h-[max(48px,min(3rem,14vw))] items-center gap-2 rounded-full border border-petrol-500 bg-petrol-900/95 px-[min(1rem,4vw)] text-[min(1rem,5vw)] font-semibold text-ivory shadow-[var(--shadow-float)] lg:min-h-12 lg:px-4 lg:text-base">
            <Flag className="size-[1.25em]" aria-hidden="true" />Report
          </Link>
        </div>

        <section aria-label={selected ? `${selected.name}` : openGroup ? `Cats around ${openGroup.zone.name}` : data.game ? "Your collection" : "Summary"}
          className={cx(panel, "max-h-[min(70dvh,34rem)] overflow-y-auto overscroll-contain squat:max-h-[calc(100dvh-var(--nav-h)-1rem)]")} data-testid="sheet">
          {saved ? <SavedBar key={saved.logs[0]?.id ?? saved.text} saved={saved} onDone={() => setSaved(null)} /> : null}
          {selected ? (
            <SelectedSheet key={selected.id} cat={selected} data={data} onClose={close} headingRef={heading} onSaved={setSaved}
              onStep={variant === "b" ? step : undefined} position={variant === "b" && index >= 0 ? `${index + 1} of ${cats.length}` : undefined} />
          ) : openGroup ? (
            <div className="px-4 pb-2 pt-2" data-testid="zone-sheet">
              <div className="flex items-center gap-2">
                <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 font-display text-xl font-bold text-ink outline-none">
                  {openGroup.zone.name} · {openGroup.cats.length} cats
                </h2>
                <button type="button" onClick={close} aria-label="Close" className="-mr-2 flex size-12 items-center justify-center rounded-full hover:bg-cream-100"><X className="size-5" aria-hidden="true" /></button>
              </div>
              <p className="text-sm text-muted">Last seen around here. Approximate area, not an exact spot.{data.isDemo ? <span className="hidden short:inline"> Demo data.</span> : null}</p>
              <ul className="mt-1 max-h-[34dvh] divide-y divide-hairline overflow-y-auto">
                {openGroup.cats.map((c) => <li key={c.id}><CatRow cat={c} onSelect={selectCat} /></li>)}
              </ul>
            </div>
          ) : data.game ? (
            <CollectionTray data={data} />
          ) : (
            <CollapsedSheet data={data} first={firstHelp} onSelect={selectCat} />
          )}
        </section>
      </div>
    </div>
  );
}

/** The lower edge of the map: the viewer's own cards, or one way to begin. It never points at a real cat the viewer
 *  has not met: a guest is offered a fictional sample, a member is offered the camera. */
function CollectionTray({ data }: { data: HomeData }) {
  const cards = data.collection;
  if (!cards.length) {
    const invite = data.invite;
    // First run as a guest: one invitation, drawn as the card it will become, with a labelled way in.
    return invite ? (
      <Link href={`/scan?meet=${invite.catId}`} data-testid="meet-invite" data-cat-name={invite.name} className="my-px flex items-center gap-3.5 rounded-[1.5rem] px-3 py-2.5 short:gap-3 short:py-2">
        <span className="block w-[min(5.5rem,22vw)] shrink-0 -rotate-3 short:w-14 lg:w-[6.5rem]" aria-hidden="true">
          <span className="block aspect-[3/4] overflow-hidden bg-ivory p-1" style={{ borderRadius: "50% 50% 9% 9% / 37.5% 37.5% 7% 7%", boxShadow: "0 8px 20px -8px rgb(0 0 0 / 0.7)" }}>
            <CatPortrait eager photoId={invite.photoId} name={invite.name} alt="" className="size-full [border-radius:50%_50%_6%_6%/39%_39%_5%_5%]" />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-sm font-semibold uppercase tracking-[0.1em] text-gold">Fictional sample<span className="max-[350px]:sr-only"> · no camera</span></span>
          <span className="block font-display text-[1.75rem] font-bold leading-tight text-ivory [overflow-wrap:anywhere] max-[350px]:text-[1.4rem] short:text-[1.4rem]">Meet {invite.name}</span>
          <span className="mt-1.5 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-tangerine px-5 font-display text-[1.1875rem] font-bold text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] short:hidden">Say hello<ArrowRight className="size-5" strokeWidth={2.6} aria-hidden="true" /></span>
        </span>
        {/* on a short phone the invitation is one slim row, so the map keeps room for its pins */}
        <span className="hidden size-12 shrink-0 items-center justify-center rounded-full bg-tangerine text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] short:flex">
          <ArrowRight className="size-6" strokeWidth={2.6} aria-hidden="true" /><span className="sr-only">Say hello</span>
        </span>
      </Link>
    ) : (
      <Link href="/scan" data-testid="start-collection" className="flex min-h-[5.5rem] items-center gap-3 rounded-[1.5rem] p-3 pl-4">
        <span className="min-w-0 flex-1">
          <span className="block font-display text-xl font-bold leading-tight text-ivory">Start your collection</span>
          <span className="block text-sm leading-snug text-mist">A card appears the first time you save a sighting of a cat you have seen yourself.</span>
        </span>
        <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-tangerine text-white"><Camera className="size-6" /></span>
      </Link>
    );
  }
  const latest = cards[0];
  const view = (c: (typeof cards)[number]) => ({ id: c.catId, name: c.name, stage: c.stage, base: c.base, metOn: c.metOn, portraitPhotoId: c.photoId, portraitFocus: c.focus });
  return (
    <div className="flex items-stretch gap-2.5 px-3 pb-2 pt-1.5 lg:pb-2.5 lg:pt-2" data-testid="collection-tray">
      {/* the label stands beside the cards, not above them, so the whole height of the tray goes to the cards */}
      <div className="flex w-[min(7.25rem,32vw)] shrink-0 flex-col justify-center lg:w-40">
        <h2 className="font-display text-[min(1.125rem,5.2vw)] font-bold leading-[1.15] text-ivory [overflow-wrap:anywhere] max-[350px]:text-[min(1rem,5vw)] lg:text-xl" data-testid="continue-collection">Continue your collection</h2>
        {cards.length < 3 ? (
          <Link href={latest.stage === "friend" ? "/collection" : `/collection/${latest.catId}`} className="inline-flex min-h-[max(48px,min(3rem,14vw))] items-center text-[min(0.875rem,4.6vw)] font-semibold leading-tight text-gold underline underline-offset-4 [overflow-wrap:anywhere] lg:min-h-12 lg:text-sm" data-testid="tray-help">
            {latest.stage === "friend" ? "Open your collection" : `Help ${latest.name}`}
          </Link>
        ) : (
          <Link href="/collection" className="inline-flex min-h-[max(48px,min(3rem,14vw))] min-w-12 items-center whitespace-nowrap text-[min(0.875rem,4.6vw)] font-semibold text-gold underline underline-offset-4 lg:min-h-12 lg:text-sm" data-testid="tray-all">All {cards.length}</Link>
        )}
      </div>
      <ul data-scroll-x className="flex min-w-0 flex-1 items-stretch gap-2.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {cards.slice(0, 8).map((c) => (
          <li key={c.catId} className="w-[min(5.75rem,24vw)] shrink-0 short:w-[min(4.75rem,24vw)] lg:w-[7.25rem]">
            <Link href={`/collection/${c.catId}`} className="block rounded-[1.4rem]" data-testid={`tray-${c.name}`}>
              <CollectCard card={view(c)} />
            </Link>
          </li>
        ))}
        {/* the row always ends with the way to the next card: a scan of a cat you are with, never a named target */}
        <li className="w-[min(5.75rem,24vw)] shrink-0 short:w-[min(4.75rem,24vw)] lg:w-[7.25rem]">
          <Link href="/scan" data-testid="tray-scan" className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 border-2 border-dashed border-line px-2 text-center text-ivory hover:bg-cream-200"
            style={{ borderRadius: "50% 50% 9% 9% / 37.5% 37.5% 7% 7%" }}>
            <span aria-hidden="true" className="flex size-[min(2.75rem,11vw)] items-center justify-center rounded-full bg-tangerine text-white short:size-9"><Camera className="size-[45%]" /></span>
            <span className="font-display text-[min(1rem,5.2vw)] font-semibold leading-tight short:text-sm">Scan a cat</span>
          </Link>
        </li>
      </ul>
    </div>
  );
}

function CatRow({ cat, onSelect, selected, showArea }: { cat: HomeCat; onSelect: (id: string) => void; selected?: boolean; showArea?: boolean }) {
  return (
    <button type="button" onClick={() => onSelect(cat.id)} aria-pressed={selected} data-testid={`row-${cat.name}`}
      className={cx("flex min-h-16 w-full items-center gap-3 px-1 py-2 text-left", selected ? "bg-cream-200" : "hover:bg-cream-100")}>
      <span className={cx("relative block size-12 shrink-0 rounded-full", cat.needsHelp ? "shadow-[0_0_0_2px_#fffaf2,0_0_0_4px_#b42318]" : "")}>
        <CatPortrait eager photoId={cat.photoId} name={cat.name} alt="" className="size-full rounded-full" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-ink">{cat.name}</span>
        <span className="block truncate text-sm text-muted">
          {[showArea ? cat.zoneName ?? cat.areaNote ?? "Area unknown" : null, cat.reason === (cat.seen?.text ?? "No sighting yet") ? null : cat.seen?.text ?? "No sighting yet"].filter(Boolean).join(" · ")}
        </span>
        {cat.reason ? <span className="block text-sm"><ReasonLine cat={cat} /></span> : null}
      </span>
    </button>
  );
}

function CatList({ cats, data, selectedId, onSelect, filter }: { cats: HomeCat[]; data: HomeData; selectedId: string | null; onSelect: (id: string) => void; filter: boolean }) {
  return (
    <div className="mx-auto h-full max-w-2xl overflow-y-auto px-4 pb-40 pt-[calc(6.75rem+env(safe-area-inset-top))]" data-testid="home-list">
      <h2 className="flex min-h-12 items-center font-display text-xl font-bold text-ink">{filter ? "Cats that need a check" : "All cats"}</h2>
      {cats.length === 0 ? (
        <p className="py-6 text-muted">{filter ? "No cats need a check right now." : "No cats here yet."}</p>
      ) : (
        <ul className="divide-y divide-hairline border-y border-hairline">
          {cats.map((c) => <li key={c.id}><CatRow cat={c} onSelect={onSelect} selected={c.id === selectedId} showArea /></li>)}
        </ul>
      )}
      {!filter ? <RecentActivity data={data} /> : null}
      {!filter ? <YishunTogether data={data.together ?? null} place={data.neighbourhood} className="mt-6" /> : null}
      <p className="mt-4"><Link href="/cats" className="inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4">Search and filter all cats</Link></p>
    </div>
  );
}

function RecentActivity({ data, className }: { data: HomeData; className?: string }) {
  if (!data.activity.length) return null;
  return (
    <div className={className}>
      <h2 className="mt-6 font-display text-xl font-bold text-ink">Recent activity</h2>
      <ul className="mt-1 divide-y divide-hairline border-y border-hairline">
        {data.activity.map((a) => (
          <li key={a.id}>
            <Link href={`/logs/${a.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2">
              <span className="min-w-0 text-ink [overflow-wrap:anywhere]">{a.text}</span>
              <span className="shrink-0 text-sm text-muted" title={a.abs}>{a.when}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
