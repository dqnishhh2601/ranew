"use client";
// Map-first Home. One screen, four parts: a header with Map / List, the map (or the list), a strip of faces that
// stays in step with the map, and one bottom sheet. The selected cat lives in the address (?cat=…), so the
// browser's Back button closes the sheet and a reload keeps the selection.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { AlertCircle, X } from "lucide-react";
import type { HomeCat, HomeData } from "@/lib/home";
import { groupByZone } from "@/lib/map/view";
import { CatPortrait } from "../CatPortrait";
import { cx } from "../ui";
import { YishunTogether } from "@/components/fieldbook/YishunTogether";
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

  return (
    <div data-bleed data-testid="home" data-variant={variant}
      /* Normally exactly one screen tall: nothing scrolls and the map takes what is left. If the content cannot fit
         (very large text, a very small window) the page grows and scrolls as a whole, clear of the bottom bar,
         rather than squeezing the sheet. Side-by-side layouts keep a fixed height and scroll the panel instead. */
      className="wide:grid wide:h-[calc(100dvh-var(--nav-h))] wide:min-h-0 wide:grid-cols-[minmax(0,1fr)_23rem] wide:grid-rows-[auto_auto_minmax(0,1fr)] wide:pb-0 flex min-h-dvh flex-col bg-paper pb-[var(--nav-h)] lg:h-dvh">
      {/* On a short phone a cat's sheet needs the room: the page header steps aside until the sheet is closed
          (the sheet names the cat and carries "Demo data"), so the map keeps enough height to show the chosen portrait. */}
      <header className={cx("safe-top wide:col-start-2 wide:row-start-1 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1.5 pt-2", sheetOpen && "short:sr-only")}>
        <div className="min-w-[7rem] flex-1">
          <h1 className="font-display text-[1.75rem] font-extrabold leading-none text-ink">{data.neighbourhood}</h1>
          {data.isDemo ? <p className="mt-0.5 text-sm text-muted">Demo data{data.isGuest ? " · Guest" : ""}</p> : null}
        </div>
        {/* On the shortest phones the header steps aside while a sheet is open. The page title stays available to
            screen readers; the switch is removed entirely so that focus never lands on something invisible. */}
        <div role="group" aria-label="Show cats as" className={cx("flex shrink-0 rounded-xl border border-line p-0.5", sheetOpen && "short:hidden")}>
          {(["map", "list"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => go({ view: v === "list" ? "list" : null }, "replace")}
              className={cx("min-h-12 min-w-14 rounded-[0.6rem] px-3 text-base font-semibold", view === v ? "bg-ink text-paper" : "text-ink hover:bg-cream-100")}>
              {v === "map" ? "Map" : "List"}
            </button>
          ))}
        </div>
      </header>

      <div className="wide:col-start-1 wide:row-span-3 wide:row-start-1 wide:min-h-0 relative min-h-24 flex-1 wide:border-r wide:border-hairline">
        <div className="absolute inset-0">
        {view === "map" ? (
          <YishunMap groups={groups} selectedId={selected?.id ?? null} selectedZoneId={mapZone} onSelectCat={selectCat} onOpenZone={openZone} compact={sheetOpen}
            onOpenList={() => go({ view: "list" }, "replace")} />
        ) : (
          <CatList cats={cats} data={data} selectedId={selected?.id ?? null} onSelect={selectCat} filter={filter} />
        )}
        </div>
        <button type="button" aria-pressed={filter} disabled={data.needsHelp === 0 && !filter}
          onClick={() => go({ filter: filter ? null : "help", ...(selected && !selected.needsHelp ? { cat: null } : {}) }, "replace")}
          data-testid="needs-help-filter"
          className={cx("absolute z-30 flex min-h-12 items-center gap-2 rounded-full border px-4 text-base font-semibold shadow-[var(--shadow-float)] disabled:opacity-70",
            view === "map" ? "bottom-3 left-3" : "right-3 top-3",
            filter ? "border-ink bg-ink text-paper" : "border-line bg-paper text-ink")}>
          <AlertCircle className={cx("size-5", filter ? "text-paper" : "text-urgent")} aria-hidden="true" />
          <span className={cx(sheetOpen && view === "map" && "short:sr-only")}>Needs help</span>
          <span className={cx("tabular flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-sm", filter ? "bg-paper text-ink" : "bg-ink text-paper")} data-testid="needs-help-count">{data.needsHelp}</span>
          {filter ? <X className="size-4" aria-hidden="true" /> : null}
        </button>
      </div>

      {variant === "a" && view === "map" ? (
        <PhotoStrip cats={cats} selectedId={selected?.id ?? null} onSelect={selectCat} hideWhenShort={sheetOpen} />
      ) : null}

      <section aria-label={selected ? `${selected.name}` : openGroup ? `Cats around ${openGroup.zone.name}` : "Summary"}
        className="wide:col-start-2 wide:row-start-3 wide:min-h-0 wide:overflow-y-auto wide:border-t-0 shrink-0 border-t border-line bg-paper" data-testid="sheet">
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
              <button type="button" onClick={close} aria-label="Close" className="-mr-2 flex size-12 items-center justify-center rounded-xl hover:bg-cream-100"><X className="size-5" aria-hidden="true" /></button>
            </div>
            <p className="text-sm text-muted">Last seen around here. Approximate area, not an exact spot.{data.isDemo ? <span className="hidden short:inline"> Demo data.</span> : null}</p>
            <ul className="mt-1 max-h-[34dvh] divide-y divide-hairline overflow-y-auto">
              {openGroup.cats.map((c) => <li key={c.id}><CatRow cat={c} onSelect={selectCat} /></li>)}
            </ul>
          </div>
        ) : (
          <>
            <CollapsedSheet data={data} first={firstHelp} onSelect={selectCat} reportHref={reportHref} />
            {/* a desktop side panel has room the phone sheet does not: show what neighbours did lately */}
            {view === "map" ? <RecentActivity data={data} className="hidden px-4 pb-4 lg:block" /> : null}
          </>
        )}
      </section>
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
    <div className="h-full overflow-y-auto px-4 pb-4 pt-3" data-testid="home-list">
      <h2 className="flex min-h-12 items-center pr-44 font-display text-xl font-bold text-ink">{filter ? "Cats that need a check" : "All cats"}</h2>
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

function PhotoStrip({ cats, selectedId, onSelect, hideWhenShort }: { cats: HomeCat[]; selectedId: string | null; onSelect: (id: string) => void; hideWhenShort: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  // Keep the strip in step with the map: a cat chosen on the map scrolls into view here.
  useEffect(() => {
    if (!selectedId) return;
    const el = list.current?.querySelector<HTMLElement>(`[data-cat="${selectedId}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [selectedId]);
  return (
    <nav aria-label="Cats" className={cx("wide:col-start-2 wide:row-start-2 shrink-0 border-t border-hairline bg-paper", hideWhenShort && "short:hidden squat:hidden")} data-testid="photo-strip">
      {cats.length === 0 ? <p className="px-4 py-3 text-muted">No cats to show.</p> : (
        <ul ref={list} data-scroll-x className="wide:flex-wrap squat:flex-nowrap flex gap-1 overflow-x-auto px-3 py-1.5 [scrollbar-width:none]">
          {cats.map((c) => {
            const on = c.id === selectedId;
            return (
              <li key={c.id} className="shrink-0">
                <button type="button" data-cat={c.id} onClick={() => onSelect(c.id)} aria-pressed={on} data-testid={`strip-${c.name}`}
                  aria-label={`${c.name}${c.needsHelp && c.reason ? `, needs a check: ${c.reason}` : ""}${c.onMap ? "" : `, ${c.areaNote ?? "Area unknown"}`}`}
                  className="flex w-[4.25rem] flex-col items-center gap-1 rounded-xl px-1 pb-0.5 pt-1.5">
                  <span className={cx("relative block size-12 rounded-full",
                    on ? "shadow-[0_0_0_2px_#fffaf2,0_0_0_5px_#302720]" : c.needsHelp ? "shadow-[0_0_0_2px_#fffaf2,0_0_0_4px_#b42318]" : "shadow-[0_0_0_1px_#877262]")}>
                    <CatPortrait eager photoId={c.photoId} name={c.name} alt="" className="size-full rounded-full" />
                    {c.needsHelp ? <span aria-hidden="true" className="absolute -right-1 -top-1 flex size-[1.125rem] items-center justify-center rounded-full bg-urgent text-xs font-bold leading-none text-white ring-2 ring-paper">!</span> : null}
                  </span>
                  <span className={cx("w-full truncate text-center text-sm leading-tight", on ? "font-bold text-ink" : "text-ink")}>{c.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
