"use client";
// The one bottom sheet on Home. Collapsed it is a single line; with a cat selected it shows who, the broad area,
// when last seen and fed, one reason, and the three actions. Feed and Sighting are saved from here in two taps.
import { StampToasts } from "@/components/fieldbook/StampToast";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ChevronLeft, ChevronRight, X } from "lucide-react";
import { logCareAction, voidLogAction } from "@/app/actions/care";
import type { HomeCat, HomeData } from "@/lib/home";
import { needsHelpLine } from "@/lib/status";
import { CatPortrait } from "../CatPortrait";
import { cx } from "../ui";

// narrow padding on the smallest phones so "Sighting" stays on one line
const BTN = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-2 min-[360px]:px-4 text-base font-semibold disabled:opacity-60";
const PRIMARY = `${BTN} bg-terracotta text-white hover:bg-terracotta-deep`;
const SECONDARY = `${BTN} border border-line bg-paper text-ink hover:bg-cream-100`;
const QUIET = "inline-flex min-h-12 items-center font-semibold text-terracotta underline underline-offset-4";

export interface Saved {
  catId: string;
  text: string;
  practice: boolean;
  logs: { id: string; version: number }[];
  /** Fieldbook: cats this save introduced the member to (usually none). */
  stamps?: { catId: string; name: string }[];
}

export function ReasonLine({ cat, detail = false }: { cat: HomeCat; detail?: boolean }) {
  const text = detail ? cat.reasonDetail : cat.reason;
  if (!text) return null;
  return cat.needsHelp ? (
    <p className="flex items-start gap-1.5 font-semibold text-ink" data-testid="cat-reason">
      <AlertCircle className="mt-0.5 size-5 shrink-0 text-urgent" aria-hidden="true" />
      <span><span className="sr-only">Needs a check: </span>{text}</span>
    </p>
  ) : (
    <p className="text-muted" data-testid="cat-reason">{text}</p>
  );
}

export function CollapsedSheet({ data, first, onSelect, reportHref }: { data: HomeData; first: HomeCat | null; onSelect: (id: string) => void; reportHref: string }) {
  return (
    <div className="flex items-center gap-2 px-4 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg font-bold leading-tight text-ink" data-testid="needs-help-line">{needsHelpLine(data.needsHelp)}</p>
        {first ? (
          <button type="button" onClick={() => onSelect(first.id)} className="-my-1 inline-flex min-h-12 items-center gap-1 text-left font-semibold text-terracotta underline underline-offset-4">
            Start with {first.name}<ChevronRight className="size-4" aria-hidden="true" />
          </button>
        ) : (
          <p className="text-muted">Tap a cat to see when it was last seen and fed.</p>
        )}
      </div>
      <Link href={reportHref} className={SECONDARY}>Report</Link>
    </div>
  );
}

type Mode = "summary" | "feed" | "sighting" | "more";

export function SelectedSheet({ cat, data, onClose, onStep, position, onSaved, headingRef }: {
  cat: HomeCat;
  data: HomeData;
  onClose: () => void;
  /** Variation B: step to the previous or next cat from inside the sheet. */
  onStep?: (dir: 1 | -1) => void;
  position?: string;
  onSaved: (s: Saved) => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("summary");
  const [saw, setSaw] = useState(false);
  const [area, setArea] = useState<string>(cat.zoneId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One id per attempt at one action: a retry after a failed save reuses it, so it can never write twice.
  const requestId = useRef<string>("");
  const open = (m: Mode) => { requestId.current = crypto.randomUUID(); setError(null); setMode(m); };
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (mode !== "summary") panelRef.current?.focus(); }, [mode]);

  const reportHref = data.isGuest ? "/guest?for=report" : `/report?cat=${cat.id}`;
  const areaName = cat.zoneName ?? null;
  const defaultFromRecord = !!cat.zoneId && area === cat.zoneId;

  async function save(kind: "fed" | "seen") {
    if (saving) return;
    setSaving(true);
    setError(null);
    const directly = kind === "seen" || saw;
    try {
      const res = await logCareAction({
        catId: cat.id, requestId: requestId.current, actions: [{ type: kind }], localTime: null, note: null,
        directlySeen: directly, source: "manual", repeatWarningShown: kind === "fed" && cat.fedRecent,
        zoneId: directly && area ? area : null,
      });
      if (!res.ok) { setError(res.message); return; }
      onSaved({
        catId: cat.id, practice: res.data.practice, logs: res.data.logs.map((l) => ({ id: l.id, version: l.version })),
        text: kind === "fed" ? `${cat.name} fed, just now` : `${cat.name} seen, just now`,
        stamps: res.data.newStamps,
      });
      setMode("summary");
      router.refresh();
    } catch {
      setError("That didn't save. Check your connection and try again; it won't be saved twice.");
    } finally {
      setSaving(false);
    }
  }

  const areaField = (id: string) => (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-ink">Area where you saw {cat.name}</label>
      <select id={id} value={area} onChange={(e) => setArea(e.target.value)} className="mt-1 block min-h-12 w-full rounded-xl border border-line bg-white px-3 text-base text-ink">
        <option value="">Not sure (keeps the last area)</option>
        {data.areas.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
      </select>
      <p className="mt-1 text-sm text-muted">
        {defaultFromRecord ? "Filled in from the last sighting. Change it if you saw the cat somewhere else." : "A broad area only. Ranew never asks for the exact spot."}
      </p>
    </div>
  );

  return (
    <div className="px-4 pb-3 pt-2" data-testid="cat-sheet">
      <div className="flex items-start gap-3">
        <CatPortrait eager photoId={cat.photoId} name={cat.name} className="size-16 shrink-0 rounded-2xl" />
        <div className="min-w-0 flex-1">
          <h2 ref={headingRef} tabIndex={-1} className="truncate font-display text-2xl font-bold leading-tight text-ink outline-none">{cat.name}</h2>
          <p className="text-muted" data-testid="cat-area">{areaName ?? cat.areaNote ?? "Area unknown"}</p>
        </div>
        {onStep ? (
          <div className="flex shrink-0 items-center" role="group" aria-label="Step through cats">
            <button type="button" onClick={() => onStep(-1)} aria-label="Previous cat" className="flex size-12 items-center justify-center rounded-xl hover:bg-cream-100"><ChevronLeft className="size-5" aria-hidden="true" /></button>
            {position ? <span className="tabular px-0.5 text-sm text-muted">{position}</span> : null}
            <button type="button" onClick={() => onStep(1)} aria-label="Next cat" className="flex size-12 items-center justify-center rounded-xl hover:bg-cream-100"><ChevronRight className="size-5" aria-hidden="true" /></button>
          </div>
        ) : null}
        <button type="button" onClick={onClose} aria-label={`Close ${cat.name}`} className="-mr-2 flex size-12 shrink-0 items-center justify-center rounded-xl hover:bg-cream-100">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>

      {mode === "summary" || mode === "more" ? (
        <>
          <dl className="mt-2 space-y-0.5 text-ink">
            <div><dt className="sr-only">Last seen</dt><dd data-testid="cat-last-seen" title={cat.seen?.abs}>{cat.seen?.text ?? "No sighting yet"}</dd></div>
            <div><dt className="sr-only">Last fed</dt><dd data-testid="cat-last-fed" title={cat.fed?.abs}>{cat.fed ? `${cat.fed.text}${cat.fed.by ? ` · ${cat.fed.by}` : ""}` : "No feed on record"}</dd></div>
          </dl>
          <div className="mt-1.5"><ReasonLine cat={cat} detail /></div>
          {cat.followUpClaim || cat.reasonDetail?.startsWith("Check requested") ? (
            <p className="mt-0.5 pl-[1.625rem] text-[0.95rem] text-muted" data-testid="cat-follow-up">
              {cat.followUpClaim ?? "Nobody has said they'll check yet."}{" "}
              <Link href={`/cats/${cat.id}#follow-ups`} className="font-semibold text-terracotta underline underline-offset-4">Open the follow-up</Link>
            </p>
          ) : null}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button type="button" className={cat.suggest === "feed" ? PRIMARY : SECONDARY} onClick={() => open("feed")}>Feed</button>
            <button type="button" className={cat.suggest === "sighting" ? PRIMARY : SECONDARY} onClick={() => open("sighting")}>Sighting</button>
            <Link href={reportHref} className={SECONDARY}>Report</Link>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <Link href={`/cats/${cat.id}`} className={QUIET}>Profile</Link>
            {/* the page header (with this label) is hidden on short phones while the sheet is open */}
            {data.isDemo ? <span className="hidden text-sm text-muted short:inline">Demo data</span> : null}
            <button type="button" className={`${QUIET} min-w-12 justify-end`} aria-expanded={mode === "more"} onClick={() => setMode(mode === "more" ? "summary" : "more")}>More</button>
          </div>
          {mode === "more" ? (
            <ul className="border-t border-hairline">
              <li><Link href={data.isGuest ? "/guest?for=log" : `/cats/${cat.id}/log`} className={QUIET}>Log water, grooming or a vet visit</Link></li>
              <li><Link href={data.isGuest ? "/guest?for=log" : "/log"} className={QUIET}>Log by voice or typing</Link></li>
              <li><Link href={data.isGuest ? "/guest?for=photo" : `/photos/new?cat=${cat.id}`} className={QUIET}>Add a photo of {cat.name}</Link></li>
              <li><Link href={`/cats/${cat.id}#history`} className={QUIET}>See the care history</Link></li>
            </ul>
          ) : null}
        </>
      ) : (
        <div ref={panelRef} tabIndex={-1} className="mt-3 space-y-3 outline-none" role="group" aria-label={mode === "feed" ? `Log a feed for ${cat.name}` : `Log a sighting of ${cat.name}`}>
          {mode === "feed" ? (
            <>
              <p className="text-ink">
                {cat.fedRecent && cat.fed
                  ? <><span className="font-semibold">{cat.fed.text}{cat.fed.by ? ` by ${cat.fed.by}` : ""}.</span> Log yours only if it&apos;s a separate feed.</>
                  : <>Logs a feed for <span className="font-semibold">{cat.name}</span>, now.</>}
              </p>
              <label className="flex min-h-12 items-center gap-3 text-ink">
                <input type="checkbox" checked={saw} onChange={(e) => setSaw(e.target.checked)} className="size-6 accent-[#a43f20]" />
                I saw {cat.name} while I was there
              </label>
              {saw ? areaField("feed-area") : <p className="text-sm text-muted">Food left without seeing the cat doesn&apos;t change &ldquo;Last seen&rdquo; or the map.</p>}
            </>
          ) : (
            <>
              <p className="text-ink">Logs that you saw <span className="font-semibold">{cat.name}</span>, now.</p>
              {areaField("sighting-area")}
            </>
          )}
          <p className="text-sm text-muted">
            Time: now.{" "}
            <Link href={data.isGuest ? "/guest?for=log" : `/cats/${cat.id}/log?action=${mode === "feed" ? "fed" : "seen"}`} className="font-semibold text-terracotta underline underline-offset-4">Set a different time or add a note</Link>
          </p>
          {data.isGuest ? <p className="text-sm text-muted">Practice only: a guest log is visible to you alone and is deleted when the demo session ends.</p> : null}
          {error ? <p role="alert" className="flex items-start gap-1.5 font-semibold text-ink"><AlertCircle className="mt-0.5 size-5 shrink-0 text-urgent" aria-hidden="true" />{error}</p> : null}
          {/* where the sheet scrolls (a phone on its side, a short desktop window) the two buttons stay in view */}
          <div className="sticky bottom-[var(--nav-h)] grid grid-cols-[1fr_2fr] gap-2 bg-paper pb-2 pt-1 wide:bottom-0 lg:bottom-0">
            <button type="button" className={SECONDARY} onClick={() => setMode("summary")} disabled={saving}>Back</button>
            <button type="button" className={PRIMARY} onClick={() => save(mode === "feed" ? "fed" : "seen")} disabled={saving} data-testid="quick-save">
              {saving ? "Saving…" : error ? "Try again" : mode === "feed" ? "Confirm fed" : "Save sighting"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Confirmation after a quick save, with a way back. Stays until dismissed or replaced; never steals focus. */
export function SavedBar({ saved, onDone }: { saved: Saved; onDone: () => void }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "undone" | "failed">("idle");
  async function undo() {
    setState("busy");
    try {
      for (const l of saved.logs) {
        const res = await voidLogAction(l.id, l.version, "Logged by mistake");
        if (!res.ok) { setState("failed"); return; }
      }
      setState("undone");
      router.refresh();
    } catch {
      setState("failed");
    }
  }
  return (
    <>
    {state !== "undone" && saved.stamps?.length ? <StampToasts stamps={saved.stamps} className="border-b border-hairline px-3 py-2" /> : null}
    <div role="status" className={cx("flex items-center gap-2 border-b border-hairline bg-sage-100 px-4 py-1 text-ink")} data-testid="saved-bar">
      <p className="min-w-0 flex-1 py-2">
        {state === "undone" ? "Removed. Nothing was kept." : state === "failed" ? "Couldn't undo that here. Open the cat's history to remove it." : (
          <><span className="font-semibold">{saved.practice ? "Practice log saved" : "Saved"}:</span> {saved.text}{saved.practice ? ". Only you can see it." : ""}</>
        )}
      </p>
      {state === "idle" || state === "busy" ? <button type="button" onClick={undo} disabled={state === "busy"} className={QUIET}>Undo</button> : null}
      <button type="button" onClick={onDone} aria-label="Dismiss" className="-mr-2 flex size-12 items-center justify-center rounded-xl"><X className="size-5" aria-hidden="true" /></button>
    </div>
    </>
  );
}
