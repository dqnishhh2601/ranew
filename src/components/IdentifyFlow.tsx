"use client";
// Identify a cat from a photo. Ranew suggests; the person decides. Confirming a cat and saving the photo
// are two separate questions, and "none of these" is always available.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, ImageIcon, ScanSearch, ShieldCheck, X } from "lucide-react";
import { resolveIdentifyAction } from "@/app/actions/identify";
import type { Box, IdentifyCandidate, IdentifyResponse } from "@/server/ai/identify";
import { CatPortrait } from "./CatPortrait";
import { Button, LinkButton, Notice, cx } from "./ui";

type Step =
  | { at: "pick" }
  | { at: "preview" }
  | { at: "working" }
  | { at: "result"; res: IdentifyResponse }
  | { at: "confirm"; res: IdentifyResponse; cat: IdentifyCandidate }
  | { at: "done"; cat: IdentifyCandidate | null; saved: boolean; kept: boolean };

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

export function IdentifyFlow() {
  const [step, setStep] = useState<Step>({ at: "pick" });
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [save, setSave] = useState<boolean | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => abort.current?.abort(), []);

  const choose = (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!f.type.startsWith("image/")) return setError("That file isn't a photo. Choose a JPEG, PNG or WebP image.");
    if (f.size > 25 * 1024 * 1024) return setError("That photo is very large. Choose one under 25 MB.");
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setStep({ at: "preview" });
  };

  const submit = async (pick?: Box, force = false) => {
    if (!file) return;
    setError(null);
    setStep({ at: "working" });
    abort.current = new AbortController();
    try {
      const body = new FormData();
      body.set("photo", await shrink(file), "photo.jpg");
      if (pick) body.set("pick", JSON.stringify(pick));
      if (force) body.set("force", "1");
      const res = await fetch("/api/identify", { method: "POST", body, signal: abort.current.signal });
      const data = (await res.json().catch(() => null)) as (IdentifyResponse & { error?: { message: string } }) | null;
      if (!res.ok || !data || data.error) {
        setError(res.status === 401 ? "Your session has ended. Sign in again in a new tab, then try the photo again." : data?.error?.message ?? "We couldn't check that photo. Try again.");
        setStep({ at: "preview" });
        return;
      }
      setStep({ at: "result", res: data });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("We couldn't reach Ranew. Check your connection and try again — your photo is still here.");
      setStep({ at: "preview" });
    }
  };

  const restart = () => {
    abort.current?.abort();
    setFile(null);
    setUrl(null);
    setError(null);
    setSave(null);
    setReviewed(false);
    setStep({ at: "pick" });
  };

  const resolve = async (res: IdentifyResponse, cat: IdentifyCandidate | null, wantSave: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const r = await resolveIdentifyAction({ photoId: res.photoId, catId: cat?.catId ?? null, save: wantSave, reviewed });
      if (r.ok) setStep({ at: "done", cat, saved: r.data.saved, kept: res.canSave });
      else setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Nothing was saved — try again.");
    }
    setBusy(false);
  };

  const inputs = (
    <>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={libraryInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="identify-file" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
    </>
  );

  if (step.at === "pick") {
    return (
      <div className="space-y-4">
        {inputs}
        <div className="grid gap-3 min-[430px]:grid-cols-2">
          <button type="button" onClick={() => cameraInput.current?.click()} className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] bg-ember-600 p-4 text-lg font-semibold text-white hover:bg-ember-700">
            <Camera className="size-8" aria-hidden="true" />Take a photo
          </button>
          <button type="button" onClick={() => libraryInput.current?.click()} className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] bg-white p-4 text-lg font-semibold border border-hairline hover:bg-cream-100">
            <ImageIcon className="size-8 text-ember-700" aria-hidden="true" />Choose a photo
          </button>
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Notice tone="info" title="Before you start">
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>One cat, side-on if you can, filling most of the frame.</li>
            <li>Keep people, door numbers and street signs out of the shot.</li>
            <li>The photo is private to you and deleted unless you choose to save it. Location data is removed.</li>
          </ul>
        </Notice>
        <p className="text-cocoa-700">If your camera doesn&apos;t open, use <strong className="font-semibold">Choose a photo</strong> — or <Link href="/cats" className="font-semibold text-ember-700 underline">browse the Cats list</Link> instead.</p>
      </div>
    );
  }

  if (step.at === "preview" || step.at === "working") {
    const working = step.at === "working";
    return (
      <div className="space-y-4">
        {inputs}
        {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the person's own file */}
        {url ? <img src={url} alt="Your photo" className="max-h-[55vh] w-full rounded-[var(--radius-card)] bg-cream-200 object-contain" /> : null}
        {error ? <Notice tone="error" title="That didn't work">{error}</Notice> : null}
        {working ? (
          <div role="status" className="rounded-2xl bg-white p-4 ring-1 ring-cream-200">
            <p className="font-semibold">Looking for possible matches…</p>
            <p className="text-cocoa-700">Checking the photo and comparing it with cats in your neighbourhood. This usually takes under 10 seconds, and up to 40 when the server is busy. You can cancel at any time.</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-cream-200"><div className="h-full w-1/3 animate-pulse rounded-full bg-ember-600 motion-reduce:animate-none" /></div>
          </div>
        ) : null}
        <div className="flex gap-2">
          {working
            ? <Button type="button" tone="secondary" className="flex-1" onClick={() => { abort.current?.abort(); setStep({ at: "preview" }); }}>Cancel</Button>
            : <Button type="button" className="flex-1" onClick={() => void submit()} data-testid="identify-submit"><ScanSearch className="size-5" aria-hidden="true" />{error ? "Try again" : "Find possible matches"}</Button>}
          <Button type="button" tone="secondary" onClick={restart} disabled={working}>Different photo</Button>
        </div>
      </div>
    );
  }

  if (step.at === "done") {
    const cat = step.cat;
    return (
      <div className="space-y-4" data-testid="identify-done">
        <Notice tone="success" title={cat ? `You confirmed ${cat.name}` : "No cat linked"}>
          {step.saved ? `Your photo is now in ${cat!.name}'s gallery and will help future matches.` : step.kept ? "Your photo was deleted." : "Your photo was never kept."}
        </Notice>
        {cat ? (
          <div className="grid gap-2">
            <LinkButton href={`/cats/${cat.catId}/log?action=seen`}>Log that you saw {cat.name}</LinkButton>
            <LinkButton tone="secondary" href={`/cats/${cat.catId}`}>Open {cat.name}&apos;s profile</LinkButton>
          </div>
        ) : (
          <div className="grid gap-2">
            <LinkButton href="/cats/new">Add this cat to the field guide</LinkButton>
            <LinkButton tone="secondary" href="/cats">Browse all cats</LinkButton>
          </div>
        )}
        <button type="button" onClick={restart} className="min-h-12 font-semibold text-ember-700 underline">Identify another photo</button>
      </div>
    );
  }

  if (step.at === "confirm") {
    const { res, cat } = step;
    return (
      <div className="space-y-4" data-testid="identify-confirm">
        <div className="flex items-center gap-3 rounded-[var(--radius-card)] bg-white p-3 border border-hairline">
          <CatPortrait photoId={cat.portraitPhotoId ?? cat.matchedPhotoId} name={cat.name} className="size-16 rounded-2xl" />
          <div><p className="text-sm font-semibold uppercase tracking-wider text-cocoa-500">You said this is</p><p className="font-display text-2xl font-semibold">{cat.name}</p></div>
        </div>
        {res.canSave && res.photoId ? (
          <fieldset className="space-y-3">
            <legend className="font-display text-xl font-semibold">Save this photo to {cat.name}&apos;s gallery?</legend>
            <p className="text-cocoa-700">This is a separate choice. A saved photo is visible to members of your neighbourhood and helps Ranew suggest {cat.name} next time. If you don&apos;t save it, it is deleted now.</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={save === true} onClick={() => setSave(true)} className={cx("min-h-14 rounded-2xl px-3 font-semibold ring-1 ring-inset", save === true ? "bg-sage-100 text-sage-700 ring-sage-700" : "bg-white ring-cream-300")}>Save photo</button>
              <button type="button" aria-pressed={save === false} onClick={() => setSave(false)} className={cx("min-h-14 rounded-2xl px-3 font-semibold ring-1 ring-inset", save === false ? "bg-dusk-100 text-dusk-700 ring-dusk-700" : "bg-white ring-cream-300")}>Don&apos;t save</button>
            </div>
            {save ? (
              <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl bg-cream-100 p-3 border border-line">
                <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-[var(--color-ember-600)]" />
                <span><span className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="size-5 text-sage-700" aria-hidden="true" />I&apos;ve checked this photo</span>
                  <span className="block text-cocoa-700">No people or faces, no door numbers, car plates, street signs or anything that pinpoints where {cat.name} lives.</span></span>
              </label>
            ) : null}
          </fieldset>
        ) : (
          <Notice tone="info" title="This photo can't be saved">{res.warnings.includes("person") ? "A person may be visible, so the photo wasn't kept." : "The photo wasn't kept."} You can still log care for {cat.name}.</Notice>
        )}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="flex gap-2">
          <Button type="button" className="flex-1" data-testid="identify-finish"
            disabled={busy || (res.canSave && !!res.photoId && (save === null || (save && !reviewed)))}
            onClick={() => void resolve(res, cat, !!save && res.canSave)}>{busy ? "Saving…" : "Continue"}</Button>
          <Button type="button" tone="secondary" disabled={busy} onClick={() => { setSave(null); setReviewed(false); setStep({ at: "result", res }); }}>Back</Button>
        </div>
      </div>
    );
  }

  const { res } = step;
  const noneOfThese = (
    <div className="rounded-2xl bg-cream-100 p-3 border border-line">
      <p className="font-semibold">{res.status === "candidates" || res.similar.length ? "Not one of these?" : "What next?"}</p>
      <p className="text-cocoa-700">That&apos;s fine — similar-looking cats are common. Nothing has been linked.</p>
      <div className="mt-2 grid gap-2 min-[430px]:grid-cols-2">
        <Button type="button" tone="secondary" disabled={busy} data-testid="identify-none" onClick={() => void resolve(res, null, false)}>{res.status === "candidates" || res.similar.length ? "None of these" : "Continue without a match"}</Button>
        <Button type="button" tone="secondary" onClick={restart} disabled={busy}>Try another photo</Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="identify-result" data-status={res.status}>
      {res.status === "multiple_cats" ? (
        <>
          <Notice tone="warning" title="More than one cat in this photo">Tap the cat you mean and Ranew will look at just that one.</Notice>
          <div className="relative overflow-hidden rounded-[var(--radius-card)] bg-cream-200">
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
            {url ? <img src={url} alt="Your photo with each cat outlined" className="block w-full" /> : null}
            {res.boxes.map((b, i) => (
              <button key={i} type="button" onClick={() => void submit(b)} aria-label={`Use cat ${i + 1}`} data-testid={`identify-box-${i}`}
                className="absolute min-h-12 min-w-12 rounded-xl border-4 border-ember-600 bg-ember-600/10 focus-visible:bg-ember-600/30"
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}>
                <span className="absolute left-1 top-1 flex size-8 items-center justify-center rounded-full bg-ember-600 font-bold text-white">{i + 1}</span>
              </button>
            ))}
          </div>
          <Button type="button" tone="secondary" onClick={restart}>Use a different photo</Button>
        </>
      ) : (
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
          {url ? <img src={url} alt="Your photo" className="size-24 shrink-0 rounded-2xl bg-cream-200 object-cover" /> : null}
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold" aria-live="polite">
              {res.status === "candidates" ? (res.candidates.length === 1 ? "One possible match" : `${res.candidates.length} possible matches`)
                : res.status === "no_match" ? "No clear match"
                  : res.status === "no_references" ? "No reference photos yet"
                    : res.status === "no_cat" ? "We couldn't find a cat in this photo" : "Photo matching isn't available"}
            </h2>
            <p className="text-cocoa-700">
              {res.status === "candidates" ? "Suggestions from photo similarity — not an identification. Compare the markings before you choose."
                : res.status === "no_match" ? "Nothing looked close enough to call a possible match. This may be a cat nobody has added yet."
                  : res.status === "no_references" ? "Nobody has saved a confirmed photo of a cat in this neighbourhood yet, so there's nothing to compare with."
                    : res.status === "no_cat" ? "Try a closer, clearer photo with the whole cat in view. If there is a cat here, you can still pick it from the list yourself."
                      : `${UNAVAILABLE[res.reason ?? "unavailable"]} You can still find the cat yourself — nothing else is affected.`}
            </p>
          </div>
        </div>
      )}

      {res.warnings.map((w) => <Notice key={w} tone="warning">{WARNING_TEXT[w]}</Notice>)}

      {res.status === "candidates" ? (
        <ul className="space-y-3">
          {res.candidates.map((c) => (
            <li key={c.catId} className="rounded-[var(--radius-card)] bg-white p-3 border border-hairline" data-testid="identify-candidate">
              <div className="flex gap-3">
                <CatPortrait photoId={c.matchedPhotoId} name={c.name} className="size-24 shrink-0 rounded-2xl" alt={`Reference photo of ${c.name}`} />
                <div className="min-w-0 flex-1">
                  <p className="font-display text-xl font-semibold [overflow-wrap:anywhere]">{c.name}</p>
                  <p className="inline-block rounded-full bg-cream-200 px-2.5 py-0.5 text-sm font-semibold text-cocoa-700">Possible match</p>
                  {c.coat ? <p className="mt-1 text-cocoa-900">{c.coat}</p> : null}
                  {c.markings ? <p className="text-cocoa-700"><span className="font-semibold">Check:</span> {c.markings}</p> : null}
                  {c.zoneName ? <p className="text-sm text-cocoa-700">Usually around {c.zoneName}</p> : null}
                </div>
              </div>
              <Button type="button" className="mt-3 w-full" disabled={busy} onClick={() => { setError(null); setStep({ at: "confirm", res, cat: c }); }}>Yes, this is {c.name}</Button>
            </li>
          ))}
        </ul>
      ) : null}

      {res.status === "no_match" && res.similar.length ? (
        <section aria-labelledby="similar-heading" data-testid="identify-similar">
          <h3 id="similar-heading" className="font-display text-lg font-semibold">Similar-looking cats, not a match</h3>
          <p className="text-cocoa-700">These are only the nearest in appearance. If this cat is new here, all of them are different cats. Compare the markings yourself.</p>
          <ul className="mt-2 divide-y divide-hairline border-y border-hairline">
            {res.similar.map((c) => (
              <li key={c.catId} className="flex items-center gap-3 py-2.5" data-testid="identify-similar-cat">
                <CatPortrait photoId={c.matchedPhotoId} name={c.name} className="size-16 shrink-0 rounded-xl" alt={`Reference photo of ${c.name}`} />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{c.name}</p>
                  {c.markings ? <p className="text-sm text-cocoa-700"><span className="font-semibold">Check:</span> {c.markings}</p> : c.coat ? <p className="text-sm text-cocoa-700">{c.coat}</p> : null}
                </div>
                <Button type="button" tone="secondary" disabled={busy} onClick={() => { setError(null); setStep({ at: "confirm", res, cat: c }); }}>It&apos;s {c.name}</Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {error ? <Notice tone="error">{error}</Notice> : null}
      {res.status === "multiple_cats" ? null : res.status === "no_cat" || res.status === "unavailable" ? (
        <div className="grid gap-2 min-[430px]:grid-cols-2">
          <Button type="button" onClick={() => (res.status === "unavailable" ? void submit() : restart())}>{res.status === "unavailable" ? "Try again" : "Try another photo"}</Button>
          <LinkButton tone="secondary" href="/cats">Browse all cats</LinkButton>
          {res.status === "no_cat" ? <Button type="button" tone="secondary" className="min-[430px]:col-span-2" onClick={() => void submit(undefined, true)} data-testid="identify-force">There is a cat — compare anyway</Button> : null}
        </div>
      ) : noneOfThese}
      <button type="button" onClick={restart} className="inline-flex min-h-12 items-center gap-1.5 font-semibold text-cocoa-700"><X className="size-4" aria-hidden="true" />Discard and start over</button>
    </div>
  );
}
