"use client";
// Scan: find out which cat this is, then, separately, say whether you saw it.
//
// Ranew suggests and the person decides. The person's own photo stays on screen beside each suggestion; "None of
// these" and picking a cat by hand are always available; choosing a cat never saves anything by itself. Only after a
// cat has been chosen does the screen ask about a sighting, and it says nothing about cards before that.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, ImageIcon, Maximize2, Search, ShieldCheck, X } from "lucide-react";
import { logCareAction } from "@/app/actions/care";
import { resolveIdentifyAction } from "@/app/actions/identify";
import { CatPortrait } from "@/components/CatPortrait";
import { FictionTag } from "@/components/collect/bits";
import { Button, LinkButton, Notice, cx } from "@/components/ui";
import { GUEST_SCAN_NOTICE, type GuestSample } from "@/lib/guestGame";
import type { Box, IdentifyCandidate, IdentifyResponse } from "@/server/ai/identify";

export interface ScanCat { id: string; name: string; photoId: string | null; markings: string | null; coat: string | null }
type Chosen = { catId: string; name: string; photoId: string | null; markings: string | null };
type Source = { kind: "upload" } | { kind: "sample"; sample: GuestSample } | { kind: "meet" } | { kind: "manual" };
type Res = IdentifyResponse & { ms?: number };

type Step =
  | { at: "pick" }
  | { at: "preview" }
  | { at: "working" }
  | { at: "result"; res: Res }
  | { at: "keep"; res: Res; cat: Chosen }
  | { at: "sighting"; cat: Chosen; note: string | null }
  | { at: "done"; cat: Chosen | null; note: string | null };

const WARNING_TEXT = {
  blurry: "This photo looks blurry, so matches are less reliable. A sharper photo from the side works best.",
  person: "A person may be visible. This photo was not kept and can't be saved to the shared gallery.",
  picked_most_prominent: "More than one cat was still in the frame; the most prominent one was used.",
};
const UNAVAILABLE: Record<string, string> = {
  disabled: "Photo matching is switched off on this server.",
  timeout: "Photo matching took too long this time.",
  unavailable: "Photo matching isn't running right now.",
  busy: "Photo matching is busy right now.",
  invalid_output: "Photo matching returned something we couldn't use.",
};

/** Downscale in the browser so uploads are quick on mobile data. The server still validates and re-encodes. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1_500_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", 0.88));
  } catch {
    return file;
  }
}

/** The four corner brackets of a viewfinder, drawn over whatever is inside. */
function Brackets() {
  const c = "absolute size-9 border-ivory";
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-3">
      <span className={cx(c, "left-0 top-0 rounded-tl-2xl border-l-4 border-t-4")} />
      <span className={cx(c, "right-0 top-0 rounded-tr-2xl border-r-4 border-t-4")} />
      <span className={cx(c, "bottom-0 left-0 rounded-bl-2xl border-b-4 border-l-4")} />
      <span className={cx(c, "bottom-0 right-0 rounded-br-2xl border-b-4 border-r-4")} />
    </span>
  );
}

/** A photo opened large, for comparing markings. Closes with the button, Escape, or a tap outside. */
function Enlarge({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }} aria-label={alt}
      className="m-auto max-h-[92dvh] w-[min(94vw,44rem)] rounded-[1.5rem] bg-petrol-950 p-2 text-ivory backdrop:bg-black/75" data-testid="enlarged">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local preview or an access-checked photo */}
      <img src={src} alt={alt} className="max-h-[78dvh] w-full rounded-[1.1rem] object-contain" />
      <form method="dialog" className="mt-2"><button className="min-h-12 w-full rounded-full border border-petrol-500 font-semibold">Close</button></form>
    </dialog>
  );
}

function Tile({ src, label, alt, onOpen, testId, cropped }: { src: string | null; label: string; alt: string; onOpen: () => void; testId?: string; cropped?: boolean }) {
  return (
    <figure className="min-w-0">
      <button type="button" onClick={onOpen} disabled={!src} aria-label={`${alt}. Enlarge`} data-testid={testId} data-cropped={cropped ? "1" : undefined}
        className="relative block aspect-[4/5] w-full overflow-hidden rounded-[1.25rem] bg-petrol-800 ring-2 ring-gold">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local preview or an access-checked photo */}
        {src ? <img src={src} alt="" className="size-full object-cover" /> : null}
        <span aria-hidden="true" className="absolute bottom-1.5 right-1.5 flex size-8 items-center justify-center rounded-full bg-petrol-950/80 text-ivory"><Maximize2 className="size-4" /></span>
      </button>
      <figcaption className="mt-1 truncate text-center text-sm font-semibold">{label}</figcaption>
    </figure>
  );
}

const photoUrl = (id: string | null) => (id ? `/api/media/${id}` : null);

/** The part of a photo inside a box (fractions of width and height), with a little room around it, as an in-memory
 *  picture. Nothing is stored: the address is released when the result goes away. */
async function cropPicture(src: string, box: Box): Promise<string | null> {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  try { await img.decode(); } catch { return null; }
  const pad = 0.08, W = img.naturalWidth, H = img.naturalHeight;
  const x = Math.max(0, box.x - box.w * pad) * W, y = Math.max(0, box.y - box.h * pad) * H;
  const w = Math.min(W - x, box.w * (1 + 2 * pad) * W), h = Math.min(H - y, box.h * (1 + 2 * pad) * H);
  if (w < 8 || h < 8) return null;
  const scale = Math.min(1, 720 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : null), "image/jpeg", 0.9));
}

/** Stands in for a server result while the scripted first encounter is on screen. It is never shown as one. */
const SCRIPTED: Res = { status: "candidates", photoId: null, canSave: false, candidates: [], similar: [], warnings: [], boxes: [], reason: null, objects: [] };

export function ScanFlow({ guest, upload, samples, cats, meet, place }: {
  guest: boolean;
  /** Whether this viewer may send their own photo, and if not, why (shown to them). */
  upload: { allowed: boolean; reason: string | null };
  samples: readonly GuestSample[];
  cats: ScanCat[];
  /** Guests: the scripted first encounter. Not a recognition result, and labelled as such. */
  meet: ScanCat | null;
  place: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(meet ? { at: "result", res: SCRIPTED } : { at: "pick" });
  const [source, setSource] = useState<Source>(meet ? { kind: "meet" } : { kind: "upload" });
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickIndex, setPickIndex] = useState(0);
  const [view, setView] = useState<"matched" | "portrait">("matched");
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);
  const [save, setSave] = useState<boolean | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [q, setQ] = useState("");
  const abort = useRef<AbortController | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const requestId = useRef<string>("");

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (step.at !== "pick") heading.current?.focus(); }, [step.at]);

  const queryUrl = source.kind === "sample" ? `/api/identify/example/${source.sample.key}` : source.kind === "meet" ? photoUrl(meet?.photoId ?? null) : url;
  const queryAlt = source.kind === "sample" ? source.sample.alt : source.kind === "meet" ? `Sample photo of ${meet?.name}` : "Your photo";
  // the part of the query photo the matcher looked at, once a result says where the cat was
  const [picked, setPicked] = useState<Box | null>(null);
  const [cropUrl, setCropUrl] = useState<string | null>(null);
  const resultBox = step.at === "result" && (step.res.status === "candidates" || step.res.status === "no_match")
    ? picked ?? (step.res.boxes.length === 1 ? step.res.boxes[0] : null) : null;
  const boxKey = resultBox && queryUrl && source.kind !== "meet" ? `${queryUrl}|${resultBox.x},${resultBox.y},${resultBox.w},${resultBox.h}` : null;
  useEffect(() => {
    if (!boxKey || !resultBox || !queryUrl) return;
    let live = true, made: string | null = null;
    void cropPicture(queryUrl, resultBox).then((u) => { if (live) { made = u; setCropUrl(u); } else if (u) URL.revokeObjectURL(u); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); setCropUrl(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- boxKey stands for the photo and the box
  }, [boxKey]);

  const found = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? cats.filter((c) => `${c.name} ${c.markings ?? ""} ${c.coat ?? ""}`.toLowerCase().includes(t)).slice(0, 8) : [];
  }, [q, cats]);

  const restart = () => {
    abort.current?.abort();
    setFile(null); setUrl(null); setError(null); setSave(null); setReviewed(false); setPickIndex(0); setView("matched");
    setSource({ kind: "upload" });
    setStep({ at: "pick" });
    if (meet) router.replace("/scan");
  };

  const choose = (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!f.type.startsWith("image/")) return setError("That file isn't a photo. Choose a JPEG, PNG or WebP image.");
    if (f.size > 25 * 1024 * 1024) return setError("That photo is very large. Choose one under 25 MB.");
    setFile(f); setUrl(URL.createObjectURL(f)); setSource({ kind: "upload" });
    setStep({ at: "preview" });
  };

  const send = async (run: (signal: AbortSignal) => Promise<Response>, back: Step) => {
    setError(null); setPickIndex(0); setView("matched");
    setStep({ at: "working" });
    abort.current = new AbortController();
    try {
      const res = await run(abort.current.signal);
      const data = (await res.json().catch(() => null)) as (Res & { error?: { message: string } }) | null;
      if (!res.ok || !data || data.error) {
        setError(res.status === 401 ? "Your session has ended. Sign in again in a new tab, then try the photo again." : data?.error?.message ?? "We couldn't check that photo. Try again.");
        setStep(back);
        return;
      }
      setStep({ at: "result", res: data });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("We couldn't reach Ranew. Check your connection and try again. Your photo is still here.");
      setStep(back);
    }
  };

  const submit = (pick?: Box, force = false) => {
    if (!file) return;
    setPicked(pick ?? null);
    void send(async (signal) => {
      const body = new FormData();
      body.set("photo", await shrink(file), "photo.jpg");
      if (pick) body.set("pick", JSON.stringify(pick));
      if (force) body.set("force", "1");
      return fetch("/api/identify", { method: "POST", body, signal });
    }, { at: "preview" });
  };

  const runSample = (sample: GuestSample) => {
    setPicked(null);
    setSource({ kind: "sample", sample });
    void send((signal) => fetch(`/api/identify/example/${sample.key}`, { method: "POST", signal }), { at: "pick" });
  };

  const asChosen = (c: IdentifyCandidate): Chosen => ({ catId: c.catId, name: c.name, photoId: c.portraitPhotoId ?? c.matchedPhotoId, markings: c.markings });

  /** The person has said which cat this is. Nothing is saved by that alone. */
  const confirmIdentity = (res: Res | null, cat: Chosen) => {
    setError(null);
    if (res && res.photoId) setStep({ at: "keep", res, cat });
    else setStep({ at: "sighting", cat, note: res && !guest && source.kind === "upload" ? "Your photo was never kept." : null });
  };

  const resolve = async (res: Res, cat: Chosen | null, wantSave: boolean) => {
    setBusy(true); setError(null);
    try {
      const r = await resolveIdentifyAction({ photoId: res.photoId, catId: cat?.catId ?? null, save: wantSave, reviewed });
      if (r.ok) {
        const note = r.data.saved ? `Your photo is now in ${cat!.name}'s gallery.` : res.photoId ? "Your photo was deleted." : null;
        setStep(cat ? { at: "sighting", cat, note } : { at: "done", cat: null, note });
      } else setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Nothing was saved. Try again.");
    }
    setBusy(false);
  };

  const noneOfThese = (res: Res) => {
    if (res.photoId) void resolve(res, null, false);
    else setStep({ at: "done", cat: null, note: null });
  };

  const saveSighting = async (cat: Chosen) => {
    setBusy(true); setError(null);
    requestId.current ||= crypto.randomUUID();
    try {
      const r = await logCareAction({ catId: cat.catId, requestId: requestId.current, actions: [{ type: "seen" }], localTime: null, note: null, directlySeen: true, source: "manual", repeatWarningShown: false, zoneId: null });
      if (!r.ok) { setError(r.message); setBusy(false); return; }
      requestId.current = "";
      if (r.data.newStamps.some((s) => s.catId === cat.catId)) { router.push(`/collection/${cat.catId}?from=stamp`); return; }
      setStep({ at: "done", cat, note: r.data.practice ? `Practice sighting of ${cat.name} saved in your private demo.` : `Sighting of ${cat.name} saved.` });
    } catch {
      setError("We couldn't reach Ranew. Nothing was saved. Try again.");
    }
    setBusy(false);
  };

  const inputs = (
    <>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={libraryInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="identify-file" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
    </>
  );

  const manual = (
    <section aria-labelledby="manual-title" className="mt-6 border-t border-hairline pt-5" data-testid="scan-manual">
      <h2 id="manual-title" className="font-display text-xl font-semibold">Or find the cat yourself</h2>
      <label htmlFor="scan-q" className="sr-only">Find a cat by name or markings</label>
      <div className="relative mt-2">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden="true" />
        <input id="scan-q" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or markings, e.g. white socks" data-testid="identify-search"
          className="block min-h-12 w-full rounded-full border border-line bg-surface pl-12 pr-4 text-base text-ink placeholder:text-muted" />
      </div>
      <ul className="mt-2 divide-y divide-hairline" aria-live="polite" data-testid="manual-results">
        {found.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => { setSource({ kind: "manual" }); confirmIdentity(null, { catId: c.id, name: c.name, photoId: c.photoId, markings: c.markings }); }}
              className="flex min-h-16 w-full items-center gap-3 py-2 text-left" data-testid={`manual-${c.name}`}>
              <CatPortrait photoId={c.photoId} name={c.name} alt="" className="size-14 shrink-0 rounded-2xl" />
              <span className="min-w-0 flex-1"><span className="block font-semibold">{c.name}</span><span className="block truncate text-sm text-muted">{c.markings ?? c.coat ?? ""}</span></span>
            </button>
          </li>
        ))}
        {q.trim() && !found.length ? <li className="py-3 text-muted">No cat here matches that. <Link href="/cats" className="font-semibold underline underline-offset-4">Open the full directory</Link></li> : null}
      </ul>
      <Link href="/cats" className="mt-1 inline-flex min-h-12 items-center font-semibold underline underline-offset-4">Browse all cats in {place}</Link>
    </section>
  );

  // ───────────────────────── choose a photo ─────────────────────────
  if (step.at === "pick") {
    return (
      <div className="mx-auto max-w-md" data-testid="scan-pick">
        {inputs}
        <div className="relative flex aspect-[4/3] flex-col items-center justify-center gap-2 overflow-hidden rounded-[1.75rem] bg-petrol-800 p-6 text-center">
          <Brackets />
          <Camera className="size-10 text-gold" aria-hidden="true" />
          <p className="max-w-[16rem] text-lg font-semibold leading-snug">One cat, side-on if you can, filling most of the frame.</p>
          <p className="max-w-[16rem] text-sm text-muted">Keep people, door numbers and street signs out of the shot.</p>
        </div>
        {upload.allowed ? (
          <>
            <div className="mt-4 grid gap-3">
              <Button type="button" onClick={() => cameraInput.current?.click()} data-testid="scan-camera"><Camera className="size-6" aria-hidden="true" />{guest ? "Scan a photo" : "Take a photo"}</Button>
              <Button type="button" tone="secondary" onClick={() => libraryInput.current?.click()} data-testid="scan-library"><ImageIcon className="size-5" aria-hidden="true" />Choose a photo</Button>
            </div>
            <p className="mt-2 text-sm text-muted" data-testid="scan-notice">
              {guest ? GUEST_SCAN_NOTICE : "Your photo is private to you and deleted unless you choose to save it. Location data is removed."} If your camera doesn&apos;t open, use Choose a photo, or find the cat yourself below.
            </p>
          </>
        ) : (
          <div className="mt-4" data-testid="scan-upload-off"><Notice tone="info" title="Scanning your own photo isn't available">{upload.reason} Nothing is being shown in its place: the samples below are prepared photos, and say so.</Notice></div>
        )}
        {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}

        {samples.length ? (
          <section aria-labelledby="samples-title" className="mt-6 border-t border-hairline pt-5" data-testid="identify-examples">
            <h2 id="samples-title" className="font-display text-xl font-semibold">Try a sample</h2>
            <p className="mt-1 text-muted">Prepared photos the matcher has never been shown. Tapping one runs the real matching now and shows whatever it finds, right or wrong.</p>
            <ul data-scroll-x className="-mx-1 mt-3 flex gap-3 overflow-x-auto px-1 pb-2">
              {samples.map((s) => (
                <li key={s.key} className="w-[8.5rem] shrink-0">
                  <button type="button" onClick={() => runSample(s)} data-testid={`example-${s.key}`} className="block w-full overflow-hidden rounded-[1.25rem] border border-line bg-surface text-left">
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by an access-checked route */}
                    <img src={`/api/identify/example/${s.key}`} alt={s.alt} loading="lazy" className="aspect-square w-full bg-petrol-800 object-cover" />
                    <span className="block px-2.5 pb-2.5 pt-2">
                      <span className="block font-semibold">{s.label}</span>
                      <span className="block text-sm leading-snug text-muted">{s.kindLabel}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {manual}
      </div>
    );
  }

  // ───────────────────────── preview / working ─────────────────────────
  if (step.at === "preview" || step.at === "working") {
    const working = step.at === "working";
    return (
      <div className="mx-auto max-w-md">
        {inputs}
        <div className="relative overflow-hidden rounded-[1.75rem] bg-petrol-800">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the person's own file, or a prepared sample */}
          {queryUrl ? <img src={queryUrl} alt={queryAlt} className="max-h-[52dvh] w-full object-contain" /> : null}
          <Brackets />
        </div>
        <h2 ref={heading} tabIndex={-1} className="sr-only">{working ? "Looking for possible matches" : "Your photo"}</h2>
        {error ? <div className="mt-3"><Notice tone="error" title="That didn't work">{error}</Notice></div> : null}
        {working ? (
          <div role="status" className="mt-4 rounded-[1.5rem] border border-line bg-surface p-4">
            <p className="font-display text-xl font-semibold">Looking for possible matches…</p>
            <p className="mt-1 text-muted">Comparing with {guest ? "the fictional demo gallery" : `cats in ${place}`}. Usually under 10 seconds, up to 40 when the server is busy.</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-petrol-700"><div className="h-full w-1/3 animate-pulse rounded-full bg-tangerine motion-reduce:animate-none" /></div>
          </div>
        ) : null}
        <div className="mt-4 grid gap-3">
          {working
            ? <Button type="button" tone="secondary" onClick={() => { abort.current?.abort(); setStep(source.kind === "sample" ? { at: "pick" } : { at: "preview" }); }}>Cancel</Button>
            : <Button type="button" onClick={() => submit()} data-testid="identify-submit">{error ? "Try again" : "Find possible matches"}</Button>}
          <Button type="button" tone="secondary" onClick={restart} disabled={working}>Different photo</Button>
        </div>
      </div>
    );
  }

  // ───────────────────────── keep the photo? (members, when a private copy exists) ─────────────────────────
  if (step.at === "keep") {
    const { res, cat } = step;
    return (
      <div className="mx-auto max-w-md" data-testid="identify-confirm">
        <ChosenHeader cat={cat} headingRef={heading} />
        {res.canSave ? (
          <fieldset className="mt-4">
            <legend className="font-display text-xl font-semibold">Save this photo to {cat.name}&apos;s gallery?</legend>
            <p className="mt-1 text-muted">A separate choice from which cat it is. A saved photo is visible to members of your neighbourhood and helps Ranew suggest {cat.name} next time. If you don&apos;t save it, it is deleted now.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={save === true} onClick={() => setSave(true)} className={cx("min-h-14 rounded-2xl border-2 px-3 font-semibold", save === true ? "border-gold bg-surface" : "border-line")}>Save to gallery</button>
              <button type="button" aria-pressed={save === false} onClick={() => setSave(false)} className={cx("min-h-14 rounded-2xl border-2 px-3 font-semibold", save === false ? "border-gold bg-surface" : "border-line")}>Don&apos;t save</button>
            </div>
            {save ? (
              <label className="mt-3 flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl border border-line p-3">
                <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-[#f47a1f]" />
                <span><span className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="size-5" aria-hidden="true" />I&apos;ve checked this photo</span>
                  <span className="block text-muted">No people or faces, no door numbers, car plates, street signs or anything that pinpoints where {cat.name} lives.</span></span>
              </label>
            ) : null}
          </fieldset>
        ) : (
          <div className="mt-4"><Notice tone="info" title="This photo can't be saved">{res.warnings.includes("person") ? "A person may be visible, so the photo wasn't kept." : "The photo wasn't kept."}</Notice></div>
        )}
        {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}
        <div className="mt-5 grid gap-3">
          <Button type="button" data-testid="identify-finish" disabled={busy || (res.canSave && (save === null || (save && !reviewed)))}
            onClick={() => void resolve(res, cat, !!save && res.canSave)}>{busy ? "Saving…" : "Continue"}</Button>
          <Button type="button" tone="secondary" disabled={busy} onClick={() => { setSave(null); setReviewed(false); setStep({ at: "result", res }); }}>Back</Button>
        </div>
      </div>
    );
  }

  // ───────────────────────── did you see this cat? ─────────────────────────
  if (step.at === "sighting") {
    const { cat } = step;
    return (
      <div className="mx-auto max-w-md" data-testid="scan-sighting">
        {queryUrl && source.kind !== "manual" ? (
          <div className="relative -mx-4 overflow-hidden bg-petrol-800 sm:mx-0 sm:rounded-[1.75rem]" data-testid="sighting-photo">
            {/* eslint-disable-next-line @next/next/no-img-element -- the person's own preview, a prepared sample, or an access-checked demo photo */}
            <img src={queryUrl} alt={queryAlt} className="aspect-[10/9] w-full object-cover sm:aspect-[4/3]" />
            <Brackets />
          </div>
        ) : null}
        <div className={queryUrl && source.kind !== "manual" ? "relative -mt-6" : undefined}><ChosenHeader cat={cat} headingRef={heading} /></div>
        {step.note ? <p className="mt-3 text-muted" data-testid="scan-note">{step.note}</p> : null}
        <section aria-labelledby="sighting-title" className="mt-4 rounded-[1.5rem] border border-line bg-surface p-4">
          <h2 id="sighting-title" className="font-display text-xl font-semibold">Save a sighting of {cat.name}?</h2>
          <p className="mt-1 text-muted">
            {guest
              ? `This adds a practice sighting to your private demo. ${cat.name} is fictional, and nothing reaches a real neighbourhood.`
              : `Only if you saw ${cat.name} yourself just now. It goes on ${cat.name}'s shared care record as "seen", with no exact place.`}
          </p>
          {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}
          <div className="mt-4 grid gap-3">
            <Button type="button" disabled={busy} onClick={() => void saveSighting(cat)} data-testid="confirm-sighting">{busy ? "Saving…" : "Confirm sighting"}</Button>
            <Button type="button" tone="secondary" disabled={busy} onClick={() => setStep({ at: "done", cat, note: step.note })} data-testid="skip-sighting">Not now</Button>
          </div>
        </section>
      </div>
    );
  }

  // ───────────────────────── finished ─────────────────────────
  if (step.at === "done") {
    const cat = step.cat;
    return (
      <div className="mx-auto max-w-md text-center" data-testid="identify-done">
        <h2 ref={heading} tabIndex={-1} className="font-display text-[1.75rem] font-bold leading-tight outline-none">{cat ? `You chose ${cat.name}` : "No cat linked"}</h2>
        <p className="mt-2">{step.note ?? (cat ? "Nothing was saved." : "Nothing was linked or saved. Similar-looking cats are common, and this may be one nobody has added yet.")}</p>
        <div className="mt-5 grid gap-3">
          {cat ? (
            <>
              <LinkButton href={`/collection/${cat.catId}`}>Open {cat.name}&apos;s card</LinkButton>
              <LinkButton tone="secondary" href={`/cats/${cat.catId}`}>Open {cat.name}&apos;s profile</LinkButton>
            </>
          ) : guest ? <LinkButton tone="secondary" href="/cats">Browse the demo cats</LinkButton> : (
            <>
              <LinkButton href="/cats/new">Add this cat to the directory</LinkButton>
              <LinkButton tone="secondary" href="/cats">Browse all cats</LinkButton>
            </>
          )}
          <Button type="button" tone="secondary" onClick={restart}>Scan another photo</Button>
        </div>
      </div>
    );
  }

  // ───────────────────────── result ─────────────────────────
  const { res } = step;
  const scripted = source.kind === "meet" && meet ? meet : null;
  const shown: (IdentifyCandidate & { similarOnly?: boolean })[] = scripted
    ? [{ catId: scripted.id, name: scripted.name, coat: scripted.coat, markings: scripted.markings, zoneName: null, portraitPhotoId: scripted.photoId, matchedPhotoId: scripted.photoId ?? "", band: "possible" }]
    : res.status === "candidates" ? res.candidates.slice(0, 3)
    : res.status === "no_match" ? res.similar.slice(0, 3).map((c) => ({ ...c, similarOnly: true })) : [];
  const current = shown[Math.min(pickIndex, shown.length - 1)] ?? null;
  const refId = current ? (view === "portrait" && current.portraitPhotoId ? current.portraitPhotoId : current.matchedPhotoId || current.portraitPhotoId) : null;
  const twoViews = !!current && !!current.portraitPhotoId && !!current.matchedPhotoId && current.portraitPhotoId !== current.matchedPhotoId;
  const title = scripted ? `Is this ${scripted.name}?`
    : res.status === "candidates" ? (current ? `Is this ${current.name}?` : "Possible matches")
    : res.status === "no_match" ? "No clear match"
    : res.status === "no_references" ? "No reference photos yet"
    : res.status === "no_cat" ? "We couldn't find a cat in this photo"
    : res.status === "multiple_cats" ? "More than one cat in this photo" : "Photo matching isn't available";
  const about = scripted ? "A scripted first encounter with a fictional cat, so you can see how collecting works. It is not a recognition result: no matching ran."
    : res.status === "candidates" ? "A suggestion from photo similarity, not an identification. Compare the markings before you choose."
    : res.status === "no_match" ? (shown.length ? "Nothing looked close enough to suggest. These are only the nearest in appearance; if this cat is new here, all of them are different cats." : "Nothing looked close enough to suggest. This may be a cat nobody has added yet.")
    : res.status === "no_references" ? "Nobody has saved a confirmed photo of a cat here yet, so there's nothing to compare with."
    : res.status === "no_cat" ? "Try a closer, clearer photo with the whole cat in view. If there is a cat here, you can still find it yourself below."
    : res.status === "multiple_cats" ? "Tap the cat you mean and Ranew will look at just that one."
    : `${UNAVAILABLE[res.reason ?? "unavailable"]} You can still find the cat yourself below. Nothing else is affected.`;

  return (
    <div className="mx-auto max-w-md" data-testid="identify-result" data-status={scripted ? "scripted" : res.status} data-scope={res.scope ?? (guest ? "demo" : "neighbourhood")}>
      {inputs}
      {zoom ? <Enlarge src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} /> : null}
      <p className="mb-2 flex flex-wrap items-center justify-center gap-2 text-sm font-semibold text-muted">
        {scripted ? <FictionTag>Scripted sample · not a recognition result</FictionTag> : null}
        {source.kind === "sample" ? <FictionTag>{`${source.sample.label} · ${source.sample.kindLabel}`}</FictionTag> : null}
        {!scripted && guest ? <span data-testid="scan-scope">Demo cats only · photo not kept</span> : null}
      </p>

      {res.status === "multiple_cats" && !scripted ? (
        <div className="relative overflow-hidden rounded-[1.5rem] bg-petrol-800">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
          {queryUrl ? <img src={queryUrl} alt="Your photo with each cat outlined" className="block w-full" /> : null}
          {res.boxes.map((b, i) => (
            <button key={i} type="button" onClick={() => submit(b)} aria-label={`Use cat ${i + 1}`} data-testid={`identify-box-${i}`}
              className="absolute min-h-12 min-w-12 rounded-xl border-4 border-tangerine-bright bg-tangerine/10 focus-visible:bg-tangerine/30"
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}>
              <span className="absolute left-1 top-1 flex size-8 items-center justify-center rounded-full bg-ivory font-bold text-petrol-900 ring-2 ring-tangerine">{i + 1}</span>
            </button>
          ))}
        </div>
      ) : scripted ? (
        <div className="relative -mx-4 overflow-hidden bg-petrol-800 sm:mx-0 sm:rounded-[1.75rem]">
          {/* eslint-disable-next-line @next/next/no-img-element -- an access-checked photo of a fictional demo cat */}
          {queryUrl ? <img src={queryUrl} alt={queryAlt} className="aspect-[10/9] w-full object-cover sm:aspect-[4/3]" /> : null}
          <Brackets />
        </div>
      ) : current ? (
        <>
          <div className="grid grid-cols-2 gap-3" data-testid="scan-compare">
            <Tile src={cropUrl ?? queryUrl} label={cropUrl ? (source.kind === "upload" ? "Your photo · the cat" : "This photo · the cat") : source.kind === "upload" ? "Your photo" : "This photo"} alt={queryAlt} testId="compare-query" cropped={!!cropUrl} onOpen={() => queryUrl && setZoom({ src: queryUrl, alt: queryAlt })} />
            <Tile src={photoUrl(refId)} label={`${current.name} · on record`} alt={`Reference photo of ${current.name}`} testId="compare-reference"
              onOpen={() => { const s = photoUrl(refId); if (s) setZoom({ src: s, alt: `Reference photo of ${current.name}` }); }} />
          </div>
          {twoViews ? (
            <div role="group" aria-label={`Reference photo of ${current.name}`} className="mt-2 flex justify-end gap-2">
              {(["matched", "portrait"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} data-testid={`view-${v}`}
                  className={cx("min-h-12 rounded-full border px-4 text-sm font-semibold", view === v ? "border-ivory bg-ivory text-petrol-900" : "border-line")}>{v === "matched" ? "Closest photo" : "Profile photo"}</button>
              ))}
            </div>
          ) : null}
        </>
      ) : (
        <div className="relative overflow-hidden rounded-[1.75rem] bg-petrol-800">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the person's own file, or a prepared sample */}
          {queryUrl ? <img src={queryUrl} alt={queryAlt} className="max-h-[44dvh] w-full object-contain" /> : null}
          <Brackets />
        </div>
      )}

      <section aria-labelledby="scan-question" className={cx("relative rounded-[1.5rem] border border-line bg-surface p-4", scripted ? "-mt-6 shadow-[0_-10px_24px_-12px_rgb(0_0_0/0.6)]" : "mt-4")}>
        <div className="flex items-center gap-3">
          {scripted ? <CatPortrait photoId={scripted.photoId} name={scripted.name} alt={`${scripted.name}'s profile photo`} className="size-16 shrink-0 rounded-2xl ring-2 ring-gold" /> : null}
          <h2 id="scan-question" ref={heading} tabIndex={-1} className="min-w-0 font-display text-[1.6rem] font-bold leading-tight outline-none [overflow-wrap:anywhere]" aria-live="polite">{title}</h2>
        </div>
        <p className="mt-1 text-muted">{about}</p>
        {!scripted ? res.warnings.map((w) => <div key={w} className="mt-3"><Notice tone="warning">{WARNING_TEXT[w]}</Notice></div>) : null}

        {scripted?.markings ? <p className="mt-3" data-testid="scripted-markings"><span className="font-semibold">{scripted.name}&apos;s profile says: </span>{scripted.markings}</p> : null}

        {shown.length > 1 ? (
          <div role="group" aria-label={res.status === "candidates" ? "Possible matches" : "Similar-looking cats, not matches"} className="mt-3 flex gap-2" data-testid={res.status === "candidates" ? "scan-candidates" : "identify-similar"}>
            {shown.map((c, i) => (
              <button key={c.catId} type="button" aria-pressed={i === pickIndex} onClick={() => { setPickIndex(i); setView("matched"); }} data-testid="candidate-chip"
                className={cx("flex min-h-14 min-w-0 flex-1 flex-col items-center gap-1 rounded-2xl border-2 px-1 pb-1.5 pt-1.5 text-center", i === pickIndex ? "border-gold bg-cream-200" : "border-line")}>
                <CatPortrait photoId={c.matchedPhotoId || c.portraitPhotoId} name={c.name} alt="" className="size-12 shrink-0 rounded-xl" />
                <span className="max-w-full truncate font-display text-sm font-semibold leading-tight">{c.name}</span>
              </button>
            ))}
          </div>
        ) : null}

        {current && !scripted ? (
          <div className="mt-3" data-testid={current.similarOnly ? "identify-similar-cat" : "identify-candidate"}>
            {current.similarOnly ? <p className="mb-1 inline-block rounded-full border border-line px-2.5 py-0.5 text-sm font-semibold">Similar-looking, not a match</p> : null}
            {current.similarOnly ? <p className="font-display text-xl font-semibold leading-tight">{current.name}</p> : null}
            {current.markings ? <p><span className="font-semibold">Check: </span>{current.markings}</p> : current.coat ? <p>{current.coat}</p> : null}
            {current.zoneName ? <p className="text-sm text-muted">Usually around {current.zoneName}</p> : null}
          </div>
        ) : null}

        {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}

        <div className="mt-4 grid gap-3">
          {current ? (
            <Button type="button" tone={current.similarOnly ? "secondary" : "primary"} disabled={busy} data-testid="identify-yes"
              onClick={() => confirmIdentity(scripted ? null : res, asChosen(current))}>
              {current.similarOnly ? `It is ${current.name}` : `Yes, this is ${current.name}`}
            </Button>
          ) : null}
          {scripted ? (
            <Button type="button" tone="secondary" onClick={restart} data-testid="identify-none">Not sure</Button>
          ) : res.status === "multiple_cats" ? (
            <Button type="button" tone="secondary" onClick={restart}>Use a different photo</Button>
          ) : res.status === "no_cat" || res.status === "unavailable" ? (
            <>
              {source.kind === "upload" ? <Button type="button" onClick={() => (res.status === "unavailable" ? submit() : restart())}>{res.status === "unavailable" ? "Try again" : "Try another photo"}</Button> : null}
              {res.status === "no_cat" && source.kind === "upload" ? <Button type="button" tone="secondary" onClick={() => submit(undefined, true)} data-testid="identify-force">There is a cat. Compare anyway</Button> : null}
            </>
          ) : (
            <Button type="button" tone="secondary" disabled={busy} data-testid="identify-none" onClick={() => noneOfThese(res)}>{shown.length ? "None of these" : "Continue without a match"}</Button>
          )}
        </div>
      </section>

      {scripted ? null : manual}
      <button type="button" onClick={restart} className="mt-3 inline-flex min-h-12 items-center gap-1.5 font-semibold text-muted"><X className="size-4" aria-hidden="true" />Discard and start over</button>
    </div>
  );
}

function ChosenHeader({ cat, headingRef }: { cat: Chosen; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="flex items-center gap-3 rounded-[1.5rem] border border-line bg-surface p-3 shadow-[0_-10px_24px_-12px_rgb(0_0_0/0.6)]">
      <CatPortrait photoId={cat.photoId} name={cat.name} alt="" className="size-16 shrink-0 rounded-2xl ring-2 ring-gold" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-muted">You said this is</p>
        <h2 ref={headingRef} tabIndex={-1} className="font-display text-2xl font-bold outline-none [overflow-wrap:anywhere]" data-testid="chosen-name">{cat.name}</h2>
      </div>
    </div>
  );
}
