"use client";
// Share a photo: upload → private draft → check → caption ideas → owner review → share. The owner decides everything.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ImagePlus, ShieldCheck, Sparkles } from "lucide-react";
import { removePhotoAction, sharePhotoAction } from "@/app/actions/photos";
import { UNSAFE_HELP, unsafeTextReason } from "@/lib/safety";
import { CatPortrait } from "./CatPortrait";
import { Button, cx, Field, Notice, Select, Textarea } from "./ui";

interface Draft { photoId: string; catName: string; checked: boolean; objects: string[]; warnings: string[] }
interface Suggestion { text: string; source: "ai" | "template" }

export function PhotoShare({ cats, initialCatId }: { cats: { id: string; name: string }[]; initialCatId: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [catId, setCatId] = useState(initialCatId ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [caption, setCaption] = useState("");
  const [picked, setPicked] = useState<Suggestion | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [where, setWhere] = useState<"feed" | "gallery">("feed");
  const [busy, setBusy] = useState<"upload" | "share" | "discard" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shared = useRef(false);
  const draftId = useRef<string | null>(null);

  // leaving without sharing discards the private draft
  useEffect(() => () => { if (draftId.current && !shared.current) void removePhotoAction(draftId.current); }, []);

  const upload = async () => {
    if (!file || !catId) return;
    setBusy("upload");
    setError(null);
    try {
      const body = new FormData();
      body.set("photo", file);
      body.set("catId", catId);
      const res = await fetch("/api/photos", { method: "POST", body });
      const data = (await res.json().catch(() => null)) as (Draft & { error?: { message: string } }) | null;
      if (!res.ok || !data || data.error) setError(res.status === 401 ? "Your session has ended. Sign in again in a new tab, then try again." : data?.error?.message ?? "We couldn't upload that photo. Try again.");
      else {
        setDraft(data);
        draftId.current = data.photoId;
      }
    } catch {
      setError("We couldn't reach Ranew. Your photo is still selected — try again.");
    }
    setBusy(null);
  };

  const suggest = async () => {
    if (!draft) return;
    setSuggesting(true);
    try {
      const res = await fetch("/api/caption", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photoId: draft.photoId, objects: draft.objects }) });
      const data = (await res.json().catch(() => null)) as { suggestions?: Suggestion[]; error?: { message: string } } | null;
      if (data?.suggestions) setSuggestions(data.suggestions);
      else setError(data?.error?.message ?? "Caption ideas aren't available right now. You can write your own.");
    } catch {
      setError("Caption ideas aren't available right now. You can write your own.");
    }
    setSuggesting(false);
  };

  const share = async () => {
    if (!draft) return;
    setBusy("share");
    setError(null);
    try {
      const text = caption.trim();
      const source = !text ? null : picked ? (picked.source === "ai" ? (text === picked.text ? "ai" : "ai_edited") : "manual") : "manual";
      const r = await sharePhotoAction({ photoId: draft.photoId, caption: text || null, captionSource: source, reviewed, where });
      if (r.ok) {
        shared.current = true;
        router.push(where === "feed" ? "/photos?shared=1" : `/cats/${r.data.catId}?photo=1`);
        router.refresh();
        return;
      }
      setError(r.message);
    } catch {
      setError("We couldn't reach Ranew. Your draft is still here — try again.");
    }
    setBusy(null);
  };

  const discard = async () => {
    if (!draft) return;
    setBusy("discard");
    await removePhotoAction(draft.photoId).catch(() => {});
    draftId.current = null;
    setDraft(null);
    setFile(null);
    setCaption("");
    setSuggestions(null);
    setPicked(null);
    setReviewed(false);
    setBusy(null);
  };

  const unsafe = unsafeTextReason(caption);

  if (!draft) {
    return (
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void upload(); }}>
        <Field label="Which cat is this?" htmlFor="photo-cat">
          <Select id="photo-cat" value={catId} onChange={(e) => setCatId(e.target.value)} required>
            <option value="">Choose a cat…</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="photo-file" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} />
        <button type="button" onClick={() => input.current?.click()} className="flex min-h-24 w-full flex-col items-center justify-center gap-1 rounded-[var(--radius-card)] border-2 border-dashed border-apricot-300 bg-white p-4 font-semibold hover:bg-cream-100">
          <ImagePlus className="size-7 text-ember-700" aria-hidden="true" />{file ? <span className="[overflow-wrap:anywhere]">{file.name}</span> : "Choose a photo"}
        </button>
        <Notice tone="info">Keep people, door numbers, car plates and street signs out of the frame. Location data is removed from every upload.</Notice>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="flex gap-2">
          <Button type="submit" className="flex-1" disabled={!file || !catId || busy !== null} data-testid="photo-upload">{busy === "upload" ? "Checking photo…" : "Continue"}</Button>
          <Link href="/photos" className="inline-flex min-h-12 items-center rounded-2xl px-4 font-semibold text-cocoa-700 ring-1 ring-inset ring-cream-300">Cancel</Link>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-4" data-testid="photo-review">
      <CatPortrait photoId={draft.photoId} name={draft.catName} size="full" className="max-h-[50vh] w-full rounded-[var(--radius-card)] object-contain" alt={`Your photo of ${draft.catName}`} />
      <p className="text-cocoa-700">This is a private draft. Nobody else can see it until you share it.</p>
      {draft.warnings.includes("no_cat") ? <Notice tone="warning">We couldn&apos;t spot a cat in this photo. You can still share it if {draft.catName} is there.</Notice> : null}
      {draft.warnings.includes("multiple_cats") ? <Notice tone="info">More than one cat seems to be in the photo, so it won&apos;t be used for photo matching.</Notice> : null}
      {draft.warnings.includes("unchecked") ? <Notice tone="warning">The automatic photo check isn&apos;t available right now, so please look extra carefully for people and identifying details.</Notice> : null}

      <Field label={<>Caption <span className="font-normal text-cocoa-700">— optional</span></>} htmlFor="caption" hint={`${caption.length}/140`} error={unsafe ? UNSAFE_HELP[unsafe] : undefined}>
        <Textarea id="caption" value={caption} onChange={(e) => setCaption(e.target.value)} rows={2} maxLength={140} aria-invalid={!!unsafe} />
      </Field>
      {suggestions ? (
        <div data-testid="caption-suggestions">
          <p className="mb-2 text-sm font-semibold text-cocoa-700">Ideas — tap one to use it, then edit freely</p>
          <div className="flex flex-col gap-2">
            {suggestions.map((s) => (
              <button key={s.text} type="button" onClick={() => { setCaption(s.text); setPicked(s); }} className="min-h-12 rounded-2xl bg-white px-3 py-2 text-left ring-1 ring-inset ring-cream-300 hover:bg-cream-100">
                {s.text} <span className="text-sm text-cocoa-500">· {s.source === "ai" ? "suggested by the model on Ranew's server" : "standard wording"}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Button type="button" tone="secondary" onClick={() => void suggest()} disabled={suggesting}><Sparkles className="size-5" aria-hidden="true" />{suggesting ? "Thinking… (up to 15 seconds)" : "Suggest a caption"}</Button>
      )}

      <fieldset>
        <legend className="mb-2 font-semibold">Where should it appear?</legend>
        <div className="grid gap-2">
          {([["feed", "Photo feed and gallery", `Neighbours see it in Photos and on ${draft.catName}'s profile.`], ["gallery", "Gallery only", `Only on ${draft.catName}'s profile, not in the Photos feed.`]] as const).map(([value, title, text]) => (
            <label key={value} className={cx("flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl p-3 ring-1 ring-inset", where === value ? "bg-apricot-50 ring-apricot-300" : "bg-white ring-cream-300")}>
              <input type="radio" name="photo-where" value={value} checked={where === value} onChange={() => setWhere(value)} className="mt-0.5 size-6 shrink-0 accent-[var(--color-ember-600)]" data-testid={`photo-where-${value}`} />
              <span><span className="block font-semibold">{title}</span><span className="block text-cocoa-700">{text}</span></span>
            </label>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-cocoa-700">Either way it is visible only to members of your neighbourhood.</p>
      </fieldset>

      <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl bg-cream-100 p-3 ring-1 ring-inset ring-cream-300">
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-[var(--color-ember-600)]" data-testid="photo-reviewed" />
        <span><span className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="size-5 text-sage-700" aria-hidden="true" />I&apos;ve checked this photo</span>
          <span className="block text-cocoa-700">No people or faces, no door numbers, car plates, street signs or anything that pinpoints where {draft.catName} lives.</span></span>
      </label>
      {error ? <Notice tone="error" title="Not shared">{error}</Notice> : null}
      <div className="flex gap-2">
        <Button type="button" className="flex-1" onClick={() => void share()} disabled={!reviewed || !!unsafe || busy !== null} data-testid="photo-share">{busy === "share" ? "Sharing…" : "Share with my neighbourhood"}</Button>
        <Button type="button" tone="secondary" onClick={() => void discard()} disabled={busy !== null}>{busy === "discard" ? "Deleting…" : "Discard"}</Button>
      </div>
    </div>
  );
}
